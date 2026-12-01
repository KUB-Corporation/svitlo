(() => {
  const queueNames = Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat();
  const queueButton = document.getElementById("queueButton");
  const queueValue = document.getElementById("queueValue");
  const queueDialog = document.getElementById("queueDialog");
  const queueGrid = document.getElementById("queueGrid");
  const refreshButton = document.getElementById("refreshButton");
  const refreshIcon = refreshButton.querySelector(".refresh-icon");
  const sheetHandle = queueDialog.querySelector(".sheet-handle");
  const savedQueue = localStorage.getItem("selectedQueue")
    || localStorage.getItem("svitlo.queue");
  let selectedQueue = savedQueue && queueNames.includes(savedQueue) ? savedQueue : null;
  let dragStartY = null;
  let dragOffset = 0;

  function normalizeScheduleSnapshot(schedules) {
    if (!schedules || typeof schedules !== "object" || Array.isArray(schedules)) {
      throw new TypeError("Schedule snapshot must be an object keyed by date.");
    }

    return Object.fromEntries(
      Object.entries(schedules)
        .filter(([date]) => /^\d{4}-\d{2}-\d{2}$/.test(date))
        .sort(([dateA], [dateB]) => dateA.localeCompare(dateB))
        .map(([date, intervals]) => {
          if (!Array.isArray(intervals)) {
            throw new TypeError(`Schedule intervals for ${date} must be an array.`);
          }
          const normalized = intervals.map((interval) => {
            if (!interval || typeof interval !== "object"
              || !Number.isInteger(interval.start)
              || !Number.isInteger(interval.end)
              || interval.start < 0
              || interval.end > 1440
              || interval.start >= interval.end
              || !["on", "off", "unknown"].includes(interval.status)) {
              throw new TypeError(`Schedule interval for ${date} is invalid.`);
            }
            return {
              start: interval.start,
              end: interval.end,
              status: interval.status
            };
          }).sort((a, b) => a.start - b.start || a.end - b.end);
          return [date, normalized];
        })
    );
  }

  function readStoredSchedule(key) {
    const stored = localStorage.getItem(key);
    if (!stored) return null;
    try {
      return JSON.parse(stored);
    } catch (error) {
      console.warn(`Saved schedule data ${key} is invalid`, error);
      localStorage.removeItem(key);
      return null;
    }
  }

  window.svitloScheduleChanges = Object.freeze({
    update(queue, schedules) {
      if (!queueNames.includes(queue)) throw new TypeError("Unknown schedule queue.");
      const currentSchedules = normalizeScheduleSnapshot(schedules);
      const previousKey = `svitlo_prev_schedule_${queue}`;
      const diffKey = `svitlo_schedule_diff_${queue}`;
      const previous = readStoredSchedule(previousKey);

      if (!previous) {
        localStorage.setItem(previousKey, JSON.stringify({
          version: 1,
          schedules: currentSchedules
        }));
        return null;
      }

      let previousSchedules;
      try {
        if (previous.version !== 1) {
          throw new TypeError("Saved schedule snapshot version is unsupported.");
        }
        previousSchedules = normalizeScheduleSnapshot(previous.schedules);
      } catch (error) {
        console.warn(`Saved schedule snapshot ${previousKey} is invalid`, error);
        localStorage.removeItem(previousKey);
        localStorage.setItem(previousKey, JSON.stringify({
          version: 1,
          schedules: currentSchedules
        }));
        return null;
      }

      const changed = Object.keys(currentSchedules).some((date) =>
        Object.prototype.hasOwnProperty.call(previousSchedules, date)
        && JSON.stringify(currentSchedules[date]) !== JSON.stringify(previousSchedules[date])
      );

      if (changed) {
        localStorage.setItem(diffKey, JSON.stringify({
          changedAt: new Date().toISOString(),
          previousSchedules,
          currentSchedules
        }));
      }

      if (JSON.stringify(currentSchedules) !== JSON.stringify(previousSchedules)) {
        localStorage.setItem(previousKey, JSON.stringify({
          version: 1,
          schedules: currentSchedules
        }));
      }

      return this.get(queue);
    },
    get(queue) {
      if (!queueNames.includes(queue)) return null;
      const key = `svitlo_schedule_diff_${queue}`;
      const diff = readStoredSchedule(key);
      if (!diff) return null;
      try {
        if (typeof diff.changedAt !== "string") {
          throw new TypeError("Schedule diff timestamp is missing.");
        }
        return {
          changedAt: diff.changedAt,
          previousSchedules: normalizeScheduleSnapshot(diff.previousSchedules),
          currentSchedules: normalizeScheduleSnapshot(diff.currentSchedules)
        };
      } catch (error) {
        console.warn(`Saved schedule diff ${key} is invalid`, error);
        localStorage.removeItem(key);
        return null;
      }
    }
  });

  function openQueueDialog() {
    if (queueDialog.open) return;
    queueDialog.classList.remove("is-closing");
    queueDialog.style.removeProperty("transform");
    queueDialog.style.removeProperty("--sheet-offset");
    queueDialog.showModal();
  }

  function closeQueueDialog(offset = 0) {
    if (!queueDialog.open || queueDialog.classList.contains("is-closing")) return;
    queueDialog.style.setProperty("--sheet-offset", `${Math.max(0, offset)}px`);
    queueDialog.classList.add("is-closing");
  }

  function renderQueueOptions() {
    queueGrid.replaceChildren();

    for (const queue of queueNames) {
      const option = document.createElement("button");
      option.className = `queue-option${queue === selectedQueue ? " selected" : ""}`;
      option.type = "button";
      option.textContent = queue;
      option.setAttribute("aria-pressed", String(queue === selectedQueue));
      option.addEventListener("click", () => {
        selectedQueue = queue;
        queueValue.textContent = queue;
        localStorage.setItem("svitlo.queue", queue);
        localStorage.setItem("selectedQueue", queue);
        renderQueueOptions();
        closeQueueDialog();
        window.dispatchEvent(new CustomEvent("svitlo:queuechange", {
          detail: { queue }
        }));
      });
      queueGrid.append(option);
    }
  }

  queueValue.textContent = selectedQueue || "—";
  renderQueueOptions();

  queueButton.addEventListener("click", openQueueDialog);
  queueDialog.addEventListener("click", (event) => {
    if (event.target === queueDialog) closeQueueDialog();
  });
  queueDialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeQueueDialog();
  });
  queueDialog.addEventListener("animationend", (event) => {
    if (event.target !== queueDialog || !queueDialog.classList.contains("is-closing")) return;
    queueDialog.close();
    queueDialog.classList.remove("is-closing");
    queueDialog.style.removeProperty("transform");
    queueDialog.style.removeProperty("--sheet-offset");
  });

  sheetHandle.addEventListener("pointerdown", (event) => {
    if (!queueDialog.open || queueDialog.classList.contains("is-closing")) return;
    dragStartY = event.clientY;
    dragOffset = 0;
    queueDialog.classList.add("dragging");
    sheetHandle.setPointerCapture(event.pointerId);
  });

  sheetHandle.addEventListener("pointermove", (event) => {
    if (dragStartY === null) return;
    dragOffset = Math.max(0, event.clientY - dragStartY);
    queueDialog.style.transform = `translateY(${dragOffset}px)`;
  });

  function finishSheetDrag(event, cancelled = false) {
    if (dragStartY === null) return;
    dragStartY = null;
    queueDialog.classList.remove("dragging");
    if (sheetHandle.hasPointerCapture(event.pointerId)) {
      sheetHandle.releasePointerCapture(event.pointerId);
    }

    if (!cancelled && dragOffset >= 90) {
      closeQueueDialog(dragOffset);
    } else {
      queueDialog.style.removeProperty("transform");
    }
    dragOffset = 0;
  }

  sheetHandle.addEventListener("pointerup", (event) => {
    finishSheetDrag(event);
  });
  sheetHandle.addEventListener("pointercancel", (event) => {
    finishSheetDrag(event, true);
  });

  refreshButton.addEventListener("click", () => {
    refreshIcon.classList.remove("refreshing");
    window.requestAnimationFrame(() => refreshIcon.classList.add("refreshing"));
    window.dispatchEvent(new CustomEvent("svitlo:refresh"));
  });
  refreshIcon.addEventListener("animationend", () => {
    refreshIcon.classList.remove("refreshing");
  });
})();
