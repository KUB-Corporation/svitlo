(() => {
  const elements = {
    card: document.getElementById("heroCard"),
    status: document.getElementById("statusText"),
    updated: document.getElementById("updatedLabel"),
    caption: document.getElementById("heroCaption"),
    event: document.getElementById("nextEvent"),
    countdown: document.getElementById("countdown"),
    progressTrack: document.getElementById("progressTrack"),
    progress: document.getElementById("progressFill"),
    progressLegend: document.getElementById("progressLegend"),
    periodStart: document.getElementById("periodStart"),
    periodEnd: document.getElementById("periodEnd")
  };
  const statuses = new Set(["on", "off", "unknown"]);
  let activeData;
  let clockTimer;
  let boundaryNotified = false;

  function hideAllDetails() {
    elements.countdown.hidden = true;
    elements.progressTrack.hidden = true;
    elements.progressLegend.hidden = true;
  }

  function showNoQueue() {
    window.clearInterval(clockTimer);
    activeData = null;
    elements.card.hidden = true;
  }

  function showNoData() {
    window.clearInterval(clockTimer);
    activeData = null;
    elements.card.hidden = false;
    elements.card.className = "hero-card state-unknown";
    elements.status.textContent = "Немає даних";
    elements.updated.textContent = "";
    elements.caption.textContent = "";
    elements.event.textContent = "Немає даних";
    hideAllDetails();
  }

  function readTimestamp(value, fieldName) {
    if (value === undefined || value === null) return null;
    const timestamp = typeof value === "number" ? value : Date.parse(value);
    if (!Number.isFinite(timestamp)) {
      throw new TypeError(`${fieldName} має бути коректною датою або числом мілісекунд.`);
    }
    return timestamp;
  }

  function requireText(data, fieldName) {
    if (typeof data[fieldName] !== "string") {
      throw new TypeError(`${fieldName} має бути рядком.`);
    }
    return data[fieldName];
  }

  function formatCountdown(totalSeconds) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds]
      .map((value) => String(value).padStart(2, "0"))
      .join(":");
  }

  function renderLiveValues() {
    const now = Date.now();

    if (activeData.countdownTo !== null) {
      const secondsRemaining = Math.floor((activeData.countdownTo - now) / 1000);
      const secondsLeft = Math.max(0, secondsRemaining);
      elements.countdown.textContent = formatCountdown(secondsLeft);
      if (secondsRemaining <= 0 && !boundaryNotified) {
        boundaryNotified = true;
        window.dispatchEvent(new CustomEvent("svitlo:timeboundary"));
      }
    }

    if (activeData.periodStartAt !== null) {
      const duration = activeData.periodEndAt - activeData.periodStartAt;
      const progress = Math.max(0, Math.min(100, ((now - activeData.periodStartAt) / duration) * 100));
      elements.progress.style.transform = `scaleX(${progress / 100})`;
      elements.progressTrack.setAttribute("aria-valuenow", String(Math.round(progress)));
    }
  }

  function updateHeroCard(data) {
    if (!data) {
      showNoData();
      return;
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new TypeError("Картці потрібно передати об’єкт з даними.");
    }
    if (!statuses.has(data.status)) {
      throw new TypeError('status має бути "on", "off" або "unknown".');
    }

    const countdownTo = readTimestamp(data.countdownTo, "countdownTo");
    const periodStartAt = readTimestamp(data.periodStartAt, "periodStartAt");
    const periodEndAt = readTimestamp(data.periodEndAt, "periodEndAt");

    if ((periodStartAt === null) !== (periodEndAt === null)) {
      throw new TypeError("periodStartAt і periodEndAt потрібно передавати разом.");
    }
    if (periodStartAt !== null && periodEndAt <= periodStartAt) {
      throw new RangeError("periodEndAt має бути пізніше за periodStartAt.");
    }
    if (periodStartAt !== null
      && (typeof data.periodStart !== "string" || typeof data.periodEnd !== "string")) {
      throw new TypeError("Для періоду потрібні текстові periodStart і periodEnd.");
    }

    const statusText = requireText(data, "statusText");
    const updatedText = requireText(data, "updatedText");
    const caption = requireText(data, "caption");
    const eventText = requireText(data, "eventText");

    activeData = {
      countdownTo,
      periodStartAt,
      periodEndAt
    };
    boundaryNotified = false;

    elements.card.hidden = false;
    elements.card.className = `hero-card state-${data.status}`;
    elements.status.textContent = statusText;
    elements.updated.textContent = updatedText;
    elements.caption.textContent = caption;
    elements.event.textContent = eventText;
    elements.countdown.hidden = countdownTo === null;
    elements.progressTrack.hidden = periodStartAt === null;
    elements.progressLegend.hidden = periodStartAt === null;
    elements.periodStart.textContent = periodStartAt === null ? "—" : data.periodStart;
    elements.periodEnd.textContent = periodEndAt === null ? "—" : data.periodEnd;

    if (periodStartAt === null) {
      elements.progress.style.transform = "scaleX(0)";
      elements.progressTrack.setAttribute("aria-valuenow", "0");
    }

    renderLiveValues();
    window.clearInterval(clockTimer);
    if (countdownTo !== null || periodStartAt !== null) {
      clockTimer = window.setInterval(renderLiveValues, 1000);
    }
  }

  window.updateHeroCard = updateHeroCard;
  window.addEventListener("svitlo:hero-update", (event) => {
    updateHeroCard(event.detail);
  });
  window.addEventListener("svitlo:queuechange", (event) => {
    if (event.detail?.queue) {
      showNoData();
    } else {
      showNoQueue();
    }
  });
  window.addEventListener("svitlo:refresh", () => {
    if (elements.card.hidden) return;
  });

  const selectedQueue = localStorage.getItem("selectedQueue")
    || localStorage.getItem("svitlo.queue");
  if (selectedQueue) {
    showNoData();
  } else {
    showNoQueue();
  }
})();
