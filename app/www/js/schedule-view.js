(() => {
  const STATUS_URL = window.SVITLO_CONFIG?.STATUS_URL;
  if (!STATUS_URL) throw new Error("SVITLO_CONFIG.STATUS_URL is required.");
  const STORAGE_KEY = "svitlo.schedule.v1";
  const HISTORY_KEY = "svitlo.schedule.days.v1";
  const QUEUE_NAMES = Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat();
  const KYIV_TIME_ZONE = "Europe/Kyiv";
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: KYIV_TIME_ZONE,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const timeFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: KYIV_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });
  const elements = {
    scheduleView: document.getElementById("scheduleView"),
    scheduleEmpty: document.getElementById("scheduleEmpty"),
    scheduleEmptyTitle: document.getElementById("scheduleEmptyTitle"),
    scheduleEmptySubtitle: document.getElementById("scheduleEmptySubtitle"),
    scheduleRefreshButton: document.querySelector('[data-action="refresh-schedule"]'),
    daySwitch: document.querySelector(".day-switch"),
    yesterdayTab: document.getElementById("yesterdayTab"),
    todayTab: document.getElementById("todayTab"),
    tomorrowTab: document.getElementById("tomorrowTab"),
    yesterdayDot: document.getElementById("yesterdayDot"),
    todayDot: document.getElementById("todayDot"),
    tomorrowDot: document.getElementById("tomorrowDot"),
    shareButton: document.getElementById("shareButton"),
    balance: document.getElementById("balance"),
    timelineCard: document.getElementById("timelineCard"),
    timeline: document.getElementById("timeline"),
    timelineEmpty: document.getElementById("timelineEmpty"),
    hourLabels: document.querySelector(".hour-labels"),
    intervalsSection: document.getElementById("intervalsSection"),
    scheduleDate: document.getElementById("scheduleDate"),
    intervalCount: document.getElementById("intervalCount"),
    intervalList: document.getElementById("intervalList"),
    settingsCard: document.querySelector(".settings-card"),
    warn15MinToggle: document.getElementById("warn15MinToggle"),
    sourceNote: document.getElementById("sourceNote"),
    toast: document.getElementById("toast")
  };
  const state = {
    day: "today",
    queue: null,
    data: null,
    records: new Map(),
    fetchInProgress: false,
    toastTimer: 0
  };
  const dayOffsets = { yesterday: -1, today: 0, tomorrow: 1 };
  const dayLabels = { yesterday: "Вчора", today: "Сьогодні", tomorrow: "Завтра" };

  function isPublishedSourceStatus(sourceStatus) {
    return sourceStatus === "live" || sourceStatus === "no_outages";
  }

  function callNative(method, payload) {
    if (!window.Capacitor?.isNativePlatform?.()) return;
    const plugin = window.Capacitor.Plugins?.SvitloNativePlugin;
    if (typeof plugin?.[method] !== "function") {
      console.error(`SvitloNativePlugin.${method} is unavailable.`);
      return;
    }
    plugin[method](payload).catch((error) => {
      console.error(`SvitloNativePlugin.${method} failed`, error);
    });
  }

  function kyivDateString(date = new Date()) {
    const parts = Object.fromEntries(
      dateFormatter.formatToParts(date)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function shiftDate(dateString, days) {
    const [year, month, day] = dateString.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days, 12)).toISOString().slice(0, 10);
  }

  function targetDate(day) {
    return shiftDate(kyivDateString(), dayOffsets[day]);
  }

  function loadSavedQueue() {
    try {
      const savedQueue = localStorage.getItem("selectedQueue")
        || localStorage.getItem("svitlo.queue");
      return savedQueue && QUEUE_NAMES.includes(savedQueue) ? savedQueue : null;
    } catch {
      return null;
    }
  }

  function addRecord(records, value, dateKey, payload) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const date = value.date || dateKey;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    records.set(date, {
      ...value,
      date,
      sourceStatus: value.sourceStatus || payload.sourceStatus,
      updatedAt: value.updatedAt || payload.updatedAt
    });
  }

  function collectRecords(payload) {
    const records = new Map();
    addRecord(records, payload, payload.date, payload);
    for (const day of Object.keys(dayOffsets)) {
      addRecord(records, payload[day], targetDate(day), payload);
    }
    if (Array.isArray(payload.days)) {
      payload.days.forEach((record) => addRecord(records, record, null, payload));
    } else if (payload.days && typeof payload.days === "object") {
      for (const [date, record] of Object.entries(payload.days)) {
        addRecord(records, record, date, payload);
      }
    }
    for (const [date, record] of Object.entries(payload)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        addRecord(records, record, date, payload);
      }
    }
    return records;
  }

  function pruneRecords(records) {
    const earliest = targetDate("yesterday");
    const latest = targetDate("tomorrow");
    for (const date of records.keys()) {
      if (date < earliest || date > latest) records.delete(date);
    }
  }

  function saveRecords() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify([...state.records.values()]));
    } catch (error) {
      console.warn("Could not save schedule history", error);
    }
  }

  function saveDailySchedules(data) {
    const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(data.date || "")
      ? data.date
      : targetDate("today");
    const records = [
      [data, baseDate],
      [data.yesterday, shiftDate(baseDate, -1)],
      [data.tomorrow, shiftDate(baseDate, 1)]
    ];

    for (const [record, fallbackDate] of records) {
      if (!record || typeof record !== "object" || Array.isArray(record)) continue;
      const queues = record.queues;
      const hasSchedule = queues && typeof queues === "object"
        && Object.values(queues).some((queue) => {
          if (Array.isArray(queue)) return queue.length > 0;
          return queue && typeof queue === "object"
            && ["timeline", "intervals", "outages"].some((key) =>
              Array.isArray(queue[key]) && queue[key].length > 0
            );
        });
      if (!hasSchedule) continue;
      const date = /^\d{4}-\d{2}-\d{2}$/.test(record.date || "")
        ? record.date
        : fallbackDate;
      const saved = { ...record, date };
      if (!saved.sourceStatus && data.sourceStatus) {
        saved.sourceStatus = data.sourceStatus;
      }
      try {
        localStorage.setItem(`svitlo_schedule_${date}`, JSON.stringify(saved));
      } catch (error) {
        console.warn(`Could not save schedule for ${date}`, error);
      }
    }
  }

  function loadStoredDailySchedule(date) {
    const key = `svitlo_schedule_${date}`;
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
        throw new TypeError("Saved daily schedule must be an object.");
      }
      const records = new Map();
      addRecord(records, saved, date, saved);
      return records.get(date) || null;
    } catch (error) {
      console.warn(`Saved schedule for ${date} is invalid`, error);
      removeStoredItem(key);
      return null;
    }
  }

  function removeStoredItem(key) {
    try {
      localStorage.removeItem(key);
    } catch (error) {
      console.warn(`Could not remove saved item ${key}`, error);
    }
  }

  function loadRecords() {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      if (!Array.isArray(saved)) throw new TypeError("Saved schedule history must be an array.");
      for (const record of saved) addRecord(state.records, record, record.date, record);
      pruneRecords(state.records);
    } catch (error) {
      console.warn("Saved schedule history is invalid", error);
      removeStoredItem(HISTORY_KEY);
      state.records.clear();
    }
  }

  function updateScheduleData(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new TypeError("Schedule data must be an object.");
    }
    saveDailySchedules(data);
    state.data = data;
    const incomingRecords = collectRecords(data);
    if (state.queue) {
      const schedules = {};
      for (const [date, record] of incomingRecords) {
        if (!isPublishedSourceStatus(record.sourceStatus)) continue;
        const queueData = record.queues?.[state.queue];
        const intervals = normalizeIntervals(rawQueueIntervals(queueData));
        if (intervals.length) schedules[date] = intervals;
      }
      if (Object.keys(schedules).length) {
        try {
          window.svitloScheduleChanges?.update(state.queue, schedules);
        } catch (error) {
          console.warn("Could not compare the saved schedule snapshot", error);
        }
      }
    }
    for (const [date, record] of incomingRecords) {
      state.records.set(date, record);
    }
    const tomorrowDate = targetDate("tomorrow");
    if (!incomingRecords.has(tomorrowDate)) state.records.delete(tomorrowDate);
    pruneRecords(state.records);
    saveRecords();
    render();
    callNative("syncSchedule", { schedule: data });
  }

  function toMinute(value, isEnd = false) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(value || "");
    if (!match) return NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (isEnd && hours === 24 && minutes === 0) return 1440;
    return hours <= 23 && minutes < 60 ? hours * 60 + minutes : NaN;
  }

  function normalizeIntervals(rawIntervals) {
    if (!Array.isArray(rawIntervals)) return [];
    return rawIntervals.filter((item) =>
      item && typeof item === "object" && !Array.isArray(item)
    ).map((item) => {
      const start = toMinute(item.from || item.start);
      const end = toMinute(item.to || item.end, true);
      const stateName = String(item.state || item.status ||
        (typeof item.on === "boolean" ? (item.on ? "on" : "off") : "")
      ).toLowerCase();
      const status = ["on", "light", "true", "є"].includes(stateName)
        ? "on"
        : ["off", "dark", "false", "немає"].includes(stateName)
          ? "off"
          : "unknown";
      return { start, end, status };
    }).filter((item) =>
      Number.isFinite(item.start)
      && Number.isFinite(item.end)
      && item.start >= 0
      && item.end <= 1440
      && item.start < item.end
    ).sort((a, b) => a.start - b.start).reduce((merged, item) => {
      const previous = merged[merged.length - 1];
      if (previous && previous.end === item.start && previous.status === item.status) {
        previous.end = item.end;
      } else {
        merged.push({ ...item });
      }
      return merged;
    }, []);
  }

  function rawQueueIntervals(queueData, day) {
    let raw = Array.isArray(queueData) ? queueData : queueData?.timeline;
    if (!Array.isArray(raw) || raw.length === 0) {
      const legacy = day ? queueData?.[day] : null;
      raw = Array.isArray(legacy) ? legacy : legacy?.intervals || queueData?.intervals;
    }
    return raw;
  }

  function readDaySchedule(day) {
    const date = targetDate(day);
    let record = state.records.get(date);
    let queueData = state.queue ? record?.queues?.[state.queue] : null;
    let intervals = normalizeIntervals(rawQueueIntervals(queueData, day));
    if (day === "yesterday") {
      const currentYesterday = state.data?.yesterday;
      const currentDate = state.data?.date || targetDate("today");
      const currentYesterdayDate = currentYesterday?.date || shiftDate(currentDate, -1);
      const currentQueueData = state.queue
        ? currentYesterday?.queues?.[state.queue]
        : null;
      const currentIntervals = normalizeIntervals(
        rawQueueIntervals(currentQueueData, day)
      );
      if (currentYesterdayDate === date && currentIntervals.length > 0) {
        record = {
          ...currentYesterday,
          date,
          sourceStatus: currentYesterday.sourceStatus || state.data?.sourceStatus,
          updatedAt: currentYesterday.updatedAt || state.data?.updatedAt
        };
        queueData = currentQueueData;
        intervals = currentIntervals;
        state.records.set(date, record);
      } else {
        const savedRecord = loadStoredDailySchedule(date);
        const savedQueueData = state.queue ? savedRecord?.queues?.[state.queue] : null;
        const savedIntervals = normalizeIntervals(rawQueueIntervals(savedQueueData, day));
        if (savedIntervals.length > 0) {
          record = savedRecord;
          queueData = savedQueueData;
          intervals = savedIntervals;
          state.records.set(date, savedRecord);
        }
      }
    }
    const sourceStatus = record?.sourceStatus || state.data?.sourceStatus;
    return {
      date,
      record,
      intervals,
      published: Boolean(record && isPublishedSourceStatus(sourceStatus) && intervals.length)
    };
  }

  function findChangedIntervals(currentIntervals, previousIntervals) {
    const changes = new Map();
    if (!Array.isArray(previousIntervals)) return changes;

    const usedPrevious = new Set();
    const unmatchedCurrent = [];
    for (const [index, current] of currentIntervals.entries()) {
      const exactMatch = previousIntervals.findIndex((previous, previousIndex) =>
        !usedPrevious.has(previousIndex)
        && current.start === previous.start
        && current.end === previous.end
        && current.status === previous.status
      );
      if (exactMatch >= 0) {
        usedPrevious.add(exactMatch);
      } else {
        unmatchedCurrent.push({ index, current });
      }
    }

    for (const { index, current } of unmatchedCurrent) {
      let bestIndex = -1;
      let bestOverlap = -1;
      let bestStatusMatch = -1;
      let bestDistance = Infinity;
      for (const [previousIndex, previous] of previousIntervals.entries()) {
        if (usedPrevious.has(previousIndex)) continue;
        const overlap = Math.max(
          0,
          Math.min(current.end, previous.end) - Math.max(current.start, previous.start)
        );
        const statusMatch = current.status === previous.status ? 1 : 0;
        const distance = Math.abs(current.start - previous.start)
          + Math.abs(current.end - previous.end);
        if (
          overlap > bestOverlap
          || (overlap === bestOverlap && statusMatch > bestStatusMatch)
          || (overlap === bestOverlap && statusMatch === bestStatusMatch && distance < bestDistance)
        ) {
          bestIndex = previousIndex;
          bestOverlap = overlap;
          bestStatusMatch = statusMatch;
          bestDistance = distance;
        }
      }
      if (bestIndex >= 0) {
        usedPrevious.add(bestIndex);
        changes.set(index, previousIntervals[bestIndex]);
      } else {
        changes.set(index, null);
      }
    }
    return changes;
  }

  function getScheduleDiff(queue) {
    try {
      return window.svitloScheduleChanges?.get(queue) || null;
    } catch (error) {
      console.warn("Could not read the saved schedule comparison", error);
      return null;
    }
  }

  function formatTime(minute, isEnd = false) {
    if (isEnd && minute === 1440) return "24:00";
    const normalized = ((minute % 1440) + 1440) % 1440;
    return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
  }

  function formatDuration(minutes) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const suffix = hours === 1 ? "година" : hours >= 2 && hours <= 4 ? "години" : "годин";
    return `${hours} ${suffix}${rest ? ` ${rest} хв` : ""}`;
  }

  function formatIntervalCount(count) {
    const lastTwo = count % 100;
    const last = count % 10;
    const suffix = lastTwo >= 11 && lastTwo <= 14
      ? "інтервалів"
      : last === 1
        ? "інтервал"
        : last >= 2 && last <= 4
          ? "інтервали"
          : "інтервалів";
    return `${count} ${suffix}`;
  }

  function currentKyivMinute() {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: KYIV_TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }).formatToParts(new Date())
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    return Number(parts.hour) * 60
      + Number(parts.minute)
      + Number(parts.second) / 60;
  }

  function setTabState(day) {
    elements.daySwitch.dataset.activeDay = day;
    for (const name of Object.keys(dayOffsets)) {
      const button = elements[`${name}Tab`];
      const active = name === day;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    }
  }

  function replayEntrance(element) {
    element.classList.remove("is-entering");
    window.requestAnimationFrame(() => element.classList.add("is-entering"));
  }

  function appendHourLabel(minute, status) {
    const label = document.createElement("span");
    label.className = `hour-label ${status}`;
    label.textContent = formatTime(minute, minute === 1440);
    label.dataset.minute = String(minute);
    label.dataset.anchor = String(minute % 360 === 0);
    const left = minute / 14.4;
    const align = minute === 0 ? "start" : minute === 1440 ? "end" : "center";
    label.dataset.align = align;
    label.style.left = `${left}%`;
    label.style.transform = align === "start"
      ? "none"
      : align === "end"
        ? "translateX(-100%)"
        : "translateX(-50%)";
    elements.hourLabels.append(label);
  }

  function layoutHourLabels() {
    const labels = [...elements.hourLabels.querySelectorAll(".hour-label")];
    const width = elements.hourLabels.clientWidth;
    if (width <= 0 || labels.length < 2) return;

    const bounds = (label) => {
      const textWidth = label.offsetWidth;
      const x = width * Number(label.dataset.minute) / 1440;
      const left = label.dataset.align === "start"
        ? x
        : label.dataset.align === "end"
          ? x - textWidth
          : x - textWidth / 2;
      return { left, right: left + textWidth };
    };
    const overlaps = (candidate, existing) => {
      const next = bounds(candidate);
      return existing.some((label) => {
        const placed = bounds(label);
        return next.left < placed.right + 4 && next.right + 4 > placed.left;
      });
    };

    labels.forEach((label) => {
      label.hidden = false;
    });
    const anchors = labels
      .filter((label) => label.dataset.anchor === "true")
      .sort((a, b) => Number(a.dataset.minute) - Number(b.dataset.minute));
    const accepted = [...anchors];
    for (const label of labels
      .filter((candidate) => candidate.dataset.anchor !== "true")
      .sort((a, b) => Number(a.dataset.minute) - Number(b.dataset.minute))) {
      if (overlaps(label, accepted)) label.hidden = true;
      else accepted.push(label);
    }
  }

  function renderTimeline(schedule) {
    elements.timeline.replaceChildren();
    elements.hourLabels.replaceChildren();

    for (const [index, interval] of schedule.intervals.entries()) {
      const segment = document.createElement("span");
      const changed = schedule.changedIntervals.has(index);
      segment.className = `timeline-segment ${interval.status}${changed ? " changed" : ""}`;
      if (changed) segment.setAttribute("aria-label", "Інтервал змінено");
      segment.style.left = `${interval.start / 14.4}%`;
      segment.style.width = `${(interval.end - interval.start) / 14.4}%`;
      segment.style.setProperty("--stagger-delay", `${Math.min(index * 24, 240)}ms`);
      elements.timeline.append(segment);
    }

    if (!schedule.published) {
      const unknownSegment = document.createElement("span");
      unknownSegment.className = "timeline-segment unknown";
      unknownSegment.style.left = "0%";
      unknownSegment.style.width = "100%";
      elements.timeline.append(unknownSegment);

      for (const minute of [0, 360, 720, 1080, 1440]) {
        appendHourLabel(minute, "unknown");
      }
    } else {
      const boundaries = new Map([[0, schedule.intervals[0]?.status || "unknown"]]);

      for (const interval of schedule.intervals) {
        boundaries.set(interval.start, interval.status);
        boundaries.set(interval.end, interval.status);
      }
      boundaries.set(
        1440,
        schedule.intervals[schedule.intervals.length - 1]?.status || "unknown"
      );

      for (const [minute, status] of [...boundaries.entries()].sort((a, b) => a[0] - b[0])) {
        appendHourLabel(minute, status);
      }
    }
    layoutHourLabels();
    if (schedule.day === "today" && schedule.published) {
      const marker = document.createElement("span");
      marker.className = "now-marker";
      marker.style.setProperty(
        "--now-marker-offset",
        `${elements.timeline.clientWidth * currentKyivMinute() / 1440}px`
      );
      elements.timeline.append(marker);
    }
    elements.timelineEmpty.hidden = true;
  }

  function updateNowMarker() {
    if (state.day !== "today" || !state.queue) return;
    const marker = elements.timeline.querySelector(".now-marker");
    if (marker) {
      marker.style.setProperty(
        "--now-marker-offset",
        `${elements.timeline.clientWidth * currentKyivMinute() / 1440}px`
      );
    }
  }

  function renderIntervals(schedule) {
    elements.intervalList.replaceChildren();
    elements.intervalsSection.hidden = !schedule.published;
    const onMinutes = schedule.intervals.filter((item) => item.status === "on")
      .reduce((sum, item) => sum + item.end - item.start, 0);
    const offMinutes = schedule.intervals.filter((item) => item.status === "off")
      .reduce((sum, item) => sum + item.end - item.start, 0);
    elements.balance.innerHTML = schedule.published
      ? `Зі світлом: ${formatDuration(onMinutes)} <span>•</span> Без світла: ${formatDuration(offMinutes)}`
      : 'Зі світлом: — <span>•</span> Без світла: —';
    elements.intervalCount.textContent = formatIntervalCount(schedule.intervals.length);
    if (!schedule.published) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "Немає даних";
      elements.intervalList.append(empty);
      return;
    }
    for (const [index, interval] of schedule.intervals.entries()) {
      const row = document.createElement("div");
      const previousInterval = schedule.changedIntervals.get(index);
      const changed = schedule.changedIntervals.has(index);
      row.className = `interval-row ${interval.status}${changed ? " changed" : ""}`;
      row.style.setProperty("--stagger-delay", `${Math.min(index * 30, 240)}ms`);
      const time = document.createElement("span");
      time.className = "interval-time";
      const currentTime = document.createElement("span");
      currentTime.className = "interval-time-current";
      currentTime.textContent = `${formatTime(interval.start)} — ${formatTime(interval.end, true)}`;
      time.append(currentTime);
      if (previousInterval) {
        const previousTime = document.createElement("span");
        previousTime.className = "interval-time-previous";
        previousTime.textContent = `${formatTime(previousInterval.start)} — ${formatTime(previousInterval.end, true)}`;
        time.append(previousTime);
      }
      const changeBadge = document.createElement("span");
      changeBadge.className = "interval-change-badge";
      changeBadge.textContent = "Змінено";
      if (changed) time.append(changeBadge);
      const status = document.createElement("span");
      status.className = "interval-state";
      const dot = document.createElement("i");
      dot.setAttribute("aria-hidden", "true");
      status.append(dot, document.createTextNode(
        interval.status === "on" ? "Світло є"
          : interval.status === "off" ? "Світла немає"
            : "Немає даних"
      ));
      row.append(time, status);
      elements.intervalList.append(row);
    }
  }

  function syncHeroCard() {
    const today = readDaySchedule("today");
    const queueData = state.queue ? today.record?.queues?.[state.queue] : null;
    if (!state.queue) {
      elements.scheduleView.hidden = true;
      return;
    }
    if (!today.published || !queueData) {
      window.updateHeroCard?.(null);
      return;
    }

    const nowMinute = currentKyivMinute();
    const currentInterval = today.intervals.find((interval) =>
      interval.start <= nowMinute && nowMinute < interval.end
    );
    if (!currentInterval || currentInterval.status === "unknown") {
      window.updateHeroCard?.(null);
      return;
    }

    const isLightOn = currentInterval.status === "on";
    const hasNextChange = currentInterval.end < 1440;
    const nextChangeMinute = currentInterval.end;
    const now = Date.now();
    const minutesToChange = nextChangeMinute - nowMinute;
    const countdownTo = hasNextChange ? now + minutesToChange * 60 * 1000 : null;
    const periodStartAt = now + (currentInterval.start - nowMinute) * 60 * 1000;
    const periodEndAt = now + minutesToChange * 60 * 1000;
    const nextChangeAt = formatTime(nextChangeMinute, nextChangeMinute === 1440);

    window.updateHeroCard?.({
      status: isLightOn ? "on" : "off",
      statusText: isLightOn ? "Світло є" : "Світла немає",
      updatedText: today.record?.updatedAt
        ? `Оновлено ${timeFormatter.format(new Date(today.record.updatedAt))}`
        : "",
      caption: hasNextChange
        ? (isLightOn ? "Наступне вимкнення" : "Наступне включення")
        : "Поточний графік до кінця доби",
      eventText: hasNextChange
        ? `${isLightOn ? "Вимкнення" : "Включення"} о ${nextChangeAt}`
        : "Дані після 24:00 відсутні",
      countdownTo,
      periodStartAt,
      periodEndAt,
      periodStart: formatTime(currentInterval.start),
      periodEnd: formatTime(currentInterval.end, currentInterval.end === 1440)
    });
  }

  function render() {
    syncHeroCard();
    if (!state.queue) {
      elements.scheduleView.hidden = true;
      return;
    }
    elements.scheduleView.hidden = false;
    const schedule = readDaySchedule(state.day);
    schedule.day = state.day;
    const scheduleDiff = state.queue ? getScheduleDiff(state.queue) : null;
    schedule.previousIntervals = scheduleDiff?.currentSchedules?.[schedule.date]
      ? scheduleDiff.previousSchedules?.[schedule.date] || []
      : null;
    schedule.changedIntervals = findChangedIntervals(
      schedule.intervals,
      schedule.previousIntervals
    );
    setTabState(state.day);
    elements.scheduleDate.textContent = schedule.date;
    for (const day of Object.keys(dayOffsets)) {
      elements[`${day}Dot`].hidden = !readDaySchedule(day).published;
    }

    const hasSchedule = schedule.published && schedule.intervals.length > 0;
    elements.scheduleEmpty.hidden = hasSchedule;
    elements.timelineCard.hidden = !hasSchedule;
    elements.intervalsSection.hidden = !hasSchedule;
    elements.balance.hidden = !hasSchedule;
    elements.settingsCard.hidden = !hasSchedule;
    elements.sourceNote.hidden = !hasSchedule;

    if (!hasSchedule) {
      elements.scheduleEmptyTitle.textContent = state.day === "tomorrow"
        ? "Графік на завтра ще не опубліковано"
        : state.day === "yesterday"
          ? "Графік за вчора відсутній"
          : "Графік на сьогодні ще не опубліковано";
      elements.scheduleEmptySubtitle.textContent = state.day === "tomorrow"
        ? "Обленерго зазвичай оновлює дані ввечері. Перевірте трохи пізніше."
        : "Перевірте трохи пізніше.";
      replayEntrance(elements.scheduleEmpty);
      return;
    }

    renderTimeline(schedule);
    renderIntervals(schedule);
    replayEntrance(elements.timelineCard);
    replayEntrance(elements.intervalsSection);
    const updatedAt = schedule.record?.updatedAt || state.data?.updatedAt;
    elements.sourceNote.textContent = updatedAt
      ? `Дані графіка: Хмельницькобленерго · оновлено ${timeFormatter.format(new Date(updatedAt))}`
      : "Дані графіка: Хмельницькобленерго";
  }

  function setDay(day) {
    if (!Object.prototype.hasOwnProperty.call(dayOffsets, day)) return;
    if (state.day === day) return;
    state.day = day;
    render();
  }

  function showToast(message) {
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => elements.toast.classList.remove("show"), 2300);
  }

  function shareText() {
    const schedule = readDaySchedule(state.day);
    const intervals = schedule.published
      ? schedule.intervals.map((item) =>
        `${formatTime(item.start)}–${formatTime(item.end, true)} ${
          item.status === "on" ? "світло є" : item.status === "off" ? "світла немає" : "немає даних"
        }`
      ).join("\n")
      : "Немає даних";
    return [
      `Графік відключень — черга ${state.queue}`,
      `${dayLabels[state.day]}, ${schedule.date}`,
      intervals,
      "Джерело: Хмельницькобленерго"
    ].join("\n");
  }

  async function shareSchedule() {
    const text = shareText();
    try {
      if (navigator.share) {
        await navigator.share({ title: "Світло — графік", text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        showToast("Графік скопійовано");
      } else {
        showToast("Поширення недоступне на цьому пристрої");
      }
    } catch (error) {
      if (error.name !== "AbortError") showToast("Не вдалося поділитися графіком");
    }
  }

  async function fetchSchedule() {
    if (!state.queue || state.fetchInProgress) return;
    state.fetchInProgress = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch(`${STATUS_URL}?t=${Date.now()}`, {
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      updateScheduleData(data);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      } catch (error) {
        console.warn("Could not cache schedule data", error);
      }
    } catch (error) {
      console.warn("Schedule refresh failed", error);
    } finally {
      window.clearTimeout(timeout);
      state.fetchInProgress = false;
    }
  }

  function loadCachedSchedule() {
    try {
      const cached = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (cached) updateScheduleData(cached);
    } catch (error) {
      console.warn("Saved schedule is invalid", error);
      removeStoredItem(STORAGE_KEY);
    }
  }

  state.queue = loadSavedQueue();
  loadRecords();
  if (state.queue) {
    loadCachedSchedule();
    fetchSchedule();
  }
  try {
    elements.warn15MinToggle.checked = localStorage.getItem("svitlo.warn15MinEnabled") !== "false";
  } catch {
    elements.warn15MinToggle.checked = true;
  }
  callNative("setNotificationsEnabled", {
    enabled: elements.warn15MinToggle.checked
  });
  render();

  elements.yesterdayTab.addEventListener("click", () => setDay("yesterday"));
  elements.todayTab.addEventListener("click", () => setDay("today"));
  elements.tomorrowTab.addEventListener("click", () => setDay("tomorrow"));
  elements.shareButton.addEventListener("click", shareSchedule);
  elements.scheduleRefreshButton.addEventListener("click", () => {
    elements.scheduleRefreshButton.classList.remove("is-refreshing");
    window.requestAnimationFrame(() => {
      elements.scheduleRefreshButton.classList.add("is-refreshing");
    });
    fetchSchedule();
  });
  elements.scheduleRefreshButton.addEventListener("animationend", () => {
    elements.scheduleRefreshButton.classList.remove("is-refreshing");
  });
  elements.scheduleView.addEventListener("animationend", (event) => {
    if (event.target.classList.contains("is-entering")) {
      event.target.classList.remove("is-entering");
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      fetchSchedule();
      syncHeroCard();
    }
  });
  window.addEventListener("online", () => fetchSchedule());
  window.addEventListener("resize", layoutHourLabels);
  elements.warn15MinToggle.addEventListener("change", (event) => {
    try {
      localStorage.setItem("svitlo.warn15MinEnabled", String(event.currentTarget.checked));
      callNative("setNotificationsEnabled", {
        enabled: event.currentTarget.checked
      });
    } catch (error) {
      console.warn("Could not save the notification setting", error);
    }
  });
  window.addEventListener("svitlo:queuechange", (event) => {
    if (!QUEUE_NAMES.includes(event.detail?.queue)) return;
    state.queue = event.detail.queue;
    render();
    callNative("setSelectedQueue", { queue: state.queue });
    fetchSchedule();
  });
  if (state.queue) callNative("setSelectedQueue", { queue: state.queue });
  window.updateScheduleView = updateScheduleData;
  window.addEventListener("svitlo:schedule-data", (event) => {
    updateScheduleData(event.detail);
  });
  window.addEventListener("svitlo:refresh", fetchSchedule);
  window.addEventListener("svitlo:timeboundary", syncHeroCard);
  window.setInterval(fetchSchedule, 15 * 60 * 1000);
  window.setInterval(syncHeroCard, 60 * 1000);
  window.setInterval(updateNowMarker, 1000);
})();
