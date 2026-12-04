package ua.khm.svitlo

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

internal enum class SvitloPowerState {
    ON,
    OFF,
    POSSIBLE,
    UNKNOWN
}

internal data class SvitloTimelineInterval(
    val startMinute: Int,
    val endMinute: Int,
    val state: SvitloPowerState
)

internal data class SvitloTimelineModel(
    val queue: String,
    val date: String,
    val intervals: List<SvitloTimelineInterval>,
    val currentMinute: Int,
    val currentInterval: SvitloTimelineInterval?,
    val currentIntervalEndsAtMillis: Long?,
    val nextOutageAtMillis: Long?
) {
    val statusText: String
        get() = when (currentInterval?.state) {
            SvitloPowerState.ON -> "Світло є"
            SvitloPowerState.OFF -> "Світла немає"
            SvitloPowerState.POSSIBLE -> "Можливе відключення"
            else -> "Немає даних"
        }

    val summary: String
        get() {
            val interval = currentInterval ?: return "Немає даних"
            return "$statusText до ${formatMinute(interval.endMinute)}"
        }

    val outageIntervals: List<SvitloTimelineInterval>
        get() = intervals.filter {
            it.state == SvitloPowerState.OFF || it.state == SvitloPowerState.POSSIBLE
        }

    fun outageHoursText(): String = outageIntervals
        .joinToString(", ") {
            "${formatMinute(it.startMinute)}–${formatMinute(it.endMinute)}"
        }
        .ifEmpty { "відключень за графіком немає" }

    private fun formatMinute(minute: Int): String {
        if (minute == 1440) return "24:00"
        return "%02d:%02d".format(minute / 60, minute % 60)
    }

    companion object {
        private const val KYIV_TIME_ZONE = "Europe/Kyiv"
        private val queuePattern = Regex("[1-6]\\.[1-2]")

        fun parse(
            json: String?,
            queue: String?,
            nowMillis: Long = System.currentTimeMillis()
        ): SvitloTimelineModel? {
            if (json.isNullOrBlank() || queue.isNullOrBlank() || !queuePattern.matches(queue)) {
                return null
            }

            return try {
                val root = JSONObject(json)
                val now = Calendar.getInstance(TimeZone.getTimeZone(KYIV_TIME_ZONE)).apply {
                    timeInMillis = nowMillis
                }
                val date = dateString(now)
                val foundRecord = findRecord(root, date)
                val foundRecordDate = foundRecord?.optString("date").orEmpty()
                val rootDate = root.optString("date")
                val currentRecord = foundRecord?.takeIf {
                    foundRecordDate == date
                        || (foundRecordDate.isBlank() && (rootDate.isBlank() || rootDate == date))
                }
                val isMidnightTransition = now.get(Calendar.HOUR_OF_DAY) == 0
                    && now.get(Calendar.MINUTE) < 15
                val rootRecord = if (
                    root.optJSONObject("queues") != null
                    && isMidnightTransition
                    && rootDate != date
                ) root else null
                val record = currentRecord ?: rootRecord ?: return null
                val sourceStatus = record.optString(
                    "sourceStatus",
                    root.optString("sourceStatus")
                )
                if (sourceStatus != "live" && sourceStatus != "no_outages") return null

                val queues = record.optJSONObject("queues") ?: record
                val queueData = queues.opt(queue)
                val rawIntervals = when (queueData) {
                    is JSONArray -> queueData
                    is JSONObject -> queueData.optJSONArray("timeline")
                        ?: queueData.optJSONArray("intervals")
                        ?: queueData.optJSONArray("today")
                        ?: queueData.optJSONObject("today")?.optJSONArray("intervals")
                    else -> null
                } ?: return null
                val intervals = normalize(rawIntervals)
                val minuteNow = now.get(Calendar.HOUR_OF_DAY) * 60
                    + now.get(Calendar.MINUTE)
                val current = intervals.firstOrNull {
                    it.startMinute <= minuteNow && minuteNow < it.endMinute
                }
                val nextOutage = intervals
                    .filter {
                        (it.state == SvitloPowerState.OFF || it.state == SvitloPowerState.POSSIBLE)
                            && it.startMinute > minuteNow
                    }
                    .minOfOrNull { it.startMinute }
                    ?.let { minute -> timeAt(date, minute) }

                SvitloTimelineModel(
                    queue = queue,
                    date = date,
                    intervals = intervals,
                    currentMinute = minuteNow,
                    currentInterval = current,
                    currentIntervalEndsAtMillis = current?.let {
                        timeAt(date, it.endMinute)
                    },
                    nextOutageAtMillis = nextOutage
                )
            } catch (error: JSONException) {
                throw IllegalArgumentException("Invalid status.json schedule data.", error)
            }
        }

        private fun findRecord(root: JSONObject, date: String): JSONObject? {
            root.optJSONObject(date)?.let { return it }
            root.optJSONObject("today")?.let { return it }
            if (root.optString("date") == date) return root
            return when (val days = root.opt("days")) {
                is JSONObject -> days.optJSONObject(date)
                is JSONArray -> (0 until days.length())
                    .asSequence()
                    .mapNotNull { days.optJSONObject(it) }
                    .firstOrNull { it.optString("date") == date }
                else -> null
            }
        }

        private fun normalize(raw: JSONArray): List<SvitloTimelineInterval> {
            val sorted = (0 until raw.length())
                .mapNotNull { raw.optJSONObject(it) }
                .mapNotNull { interval ->
                    val start = parseMinute(interval.optString("from", interval.optString("start")))
                        ?: return@mapNotNull null
                    val end = parseMinute(
                        interval.optString("to", interval.optString("end")),
                        isEnd = true
                    ) ?: return@mapNotNull null
                    if (start >= end) return@mapNotNull null
                    SvitloTimelineInterval(start, end, parseState(interval))
                }
                .sortedBy { it.startMinute }

            val merged = mutableListOf<SvitloTimelineInterval>()
            for (interval in sorted) {
                val previous = merged.lastOrNull()
                if (previous != null
                    && previous.endMinute == interval.startMinute
                    && previous.state == interval.state
                ) {
                    merged[merged.lastIndex] = previous.copy(endMinute = interval.endMinute)
                } else {
                    merged.add(interval)
                }
            }
            return merged
        }

        private fun parseState(interval: JSONObject): SvitloPowerState {
            val raw = interval.optString(
                "state",
                interval.optString("status")
            ).trim().lowercase()
            val possible = interval.optBoolean("possible", false)
                || interval.optBoolean("maybe", false)
                || raw.contains("possible")
                || raw.contains("maybe")
                || raw.contains("можлив")
                || raw.contains("ймовірн")
            if (possible) return SvitloPowerState.POSSIBLE
            if (raw in setOf("on", "light", "true", "є")) return SvitloPowerState.ON
            if (raw in setOf("off", "dark", "false", "немає")) return SvitloPowerState.OFF
            return if (interval.opt("on") is Boolean) {
                if (interval.optBoolean("on")) SvitloPowerState.ON else SvitloPowerState.OFF
            } else {
                SvitloPowerState.UNKNOWN
            }
        }

        private fun parseMinute(value: String, isEnd: Boolean = false): Int? {
            val parts = value.split(":")
            if (parts.size != 2) return null
            val hours = parts[0].toIntOrNull() ?: return null
            val minutes = parts[1].toIntOrNull() ?: return null
            if (isEnd && hours == 24 && minutes == 0) return 1440
            if (hours !in 0..23 || minutes !in 0..59) return null
            return hours * 60 + minutes
        }

        private fun dateString(calendar: Calendar): String = "%04d-%02d-%02d".format(
            calendar.get(Calendar.YEAR),
            calendar.get(Calendar.MONTH) + 1,
            calendar.get(Calendar.DAY_OF_MONTH)
        )

        private fun timeAt(date: String, minute: Int): Long {
            val parts = date.split("-").map(String::toInt)
            return Calendar.getInstance(TimeZone.getTimeZone(KYIV_TIME_ZONE)).apply {
                clear()
                set(parts[0], parts[1] - 1, parts[2], 0, 0, 0)
                if (minute == 1440) add(Calendar.DAY_OF_MONTH, 1)
                else {
                    set(Calendar.HOUR_OF_DAY, minute / 60)
                    set(Calendar.MINUTE, minute % 60)
                }
            }.timeInMillis
        }

    }
}
