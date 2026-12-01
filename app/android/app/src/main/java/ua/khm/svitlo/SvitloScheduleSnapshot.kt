package ua.khm.svitlo

internal data class SvitloScheduleSnapshot(
    val summary: String,
    val nextOutageAtMillis: Long?
)

internal object SvitloScheduleSnapshotReader {
    fun read(json: String?, queue: String?): SvitloScheduleSnapshot {
        val model = SvitloTimelineModel.parse(json, queue)
        return SvitloScheduleSnapshot(
            summary = model?.summary ?: if (queue.isNullOrBlank()) "Оберіть чергу" else "Немає даних",
            nextOutageAtMillis = model?.nextOutageAtMillis
        )
    }
}
