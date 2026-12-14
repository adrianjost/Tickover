import type { TrackedEntry } from "../shared/rpc.ts";
import { bridge } from "./bridge.ts";
import { formatTime, parseTime } from "./time-format.ts";

const DAYS_PER_PAGE = 30;
const MINUTE = 60 * 1000;
const DAYS_AHEAD = 365;

function el<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

function isoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
}

/** Calendar days from `from` to `to` in the local time zone. */
function daysBetween(from: Date, to: Date): number {
  const midnight = (date: Date) => new Date(`${isoDate(date)}T00:00`).getTime();
  return Math.round((midnight(to) - midnight(from)) / 86_400_000);
}

function formatDuration(ms: number, withSeconds = false): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  if (!withSeconds) return `${hours}:${minutes}`;
  // A running timer shows hours only once it has run for one.
  return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${Number(minutes)}:${seconds}`;
}

function entryMs(entry: TrackedEntry): number {
  const end = entry.end ? Date.parse(entry.end) : Date.now();
  return end - Date.parse(entry.start);
}

function dayHeading(day: string): string {
  const today = isoDate(new Date());
  if (day === today) return "Today";
  if (day === isoDate(addDays(new Date(), -1))) return "Yesterday";
  if (day === isoDate(addDays(new Date(), 1))) return "Tomorrow";
  return new Date(`${day}T00:00`).toLocaleDateString([], {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/**
 * Timer button, time entry list and entry editor; only active with a self-hosted server.
 * The web UI shows the list all the time instead of in the #entries view.
 */
// Page padding, the dashboard at its narrowest, the gap and the sidebar.
const SIDEBAR_MIN_WIDTH = 40 + 420 + 16 + 280;

export function initializeTracking({ alwaysShowEntries = false, assumeEnabled = false } = {}) {
  const timerButton = el<HTMLButtonElement>("#timer-button");
  const discardButton = el<HTMLButtonElement>("#timer-discard");
  const startEditButton = el<HTMLButtonElement>("#timer-start-edit");
  // The app shows the entries in a sidebar that can be turned off; the web page always shows them.
  const sidebar = document.querySelector<HTMLElement>("#entries-sidebar");
  const list = el<HTMLDivElement>("#entries-list");
  const moreButton = el<HTMLButtonElement>("#entries-more");
  const dialog = el<HTMLDialogElement>("#entry-dialog");
  const form = el<HTMLFormElement>("#entry-form");
  const dialogTitle = el<HTMLHeadingElement>("#entry-dialog-title");
  const dateInput = el<HTMLInputElement>("#entry-date");
  const endDateInput = el<HTMLInputElement>("#entry-end-date");
  const startInput = el<HTMLInputElement>("#entry-start");
  const endInput = el<HTMLInputElement>("#entry-end");
  const durationLabel = el<HTMLSpanElement>("#entry-duration");
  const errorLabel = el<HTMLParagraphElement>("#entry-error");
  const deleteButton = el<HTMLButtonElement>("#entry-delete");
  const saveButton = el<HTMLButtonElement>("#entry-save");

  // The web UI always tracks time, so it shows the Start button before the timer has loaded.
  let enabled = assumeEnabled;
  let running: TrackedEntry | null = null;
  let entries: TrackedEntry[] = [];
  let daysShown = DAYS_PER_PAGE;
  let editing: TrackedEntry | null = null;
  let tick: ReturnType<typeof setInterval> | null = null;
  let sidebarOpen: boolean | null = null;

  function entriesShown(): boolean {
    return alwaysShowEntries || (enabled && sidebarOpen === true);
  }

  function notifyChanged() {
    window.dispatchEvent(new Event("tracking-changed"));
  }

  // ─── Timer button ──────────────────────────────────────────────────────

  function renderTimer() {
    timerButton.hidden = !enabled;
    startEditButton.hidden = !enabled || running === null;
    discardButton.hidden = !enabled || running === null;
    if (!running) resetDiscard();
    reportSidebarButton();
    if (sidebar && sidebar.hidden === entriesShown()) {
      sidebar.hidden = !entriesShown();
      // The window widens for the sidebar instead of squeezing the chart.
      void bridge.setContentMinWidth({ width: entriesShown() ? SIDEBAR_MIN_WIDTH : 0 });
      // The chart only redraws for a new width on resize.
      window.dispatchEvent(new Event("resize"));
    }
    timerButton.classList.toggle("is-running", running !== null);
    if (running) {
      const elapsed = formatDuration(Date.now() - Date.parse(running.start), true);
      timerButton.innerHTML = `<span class="timer-icon timer-icon--stop"></span>${elapsed}`;
      timerButton.title = `Stop timer (started ${formatTime(new Date(running.start))})`;
      startEditButton.textContent = `Started ${formatTime(new Date(running.start))}`;
      startEditButton.title = "Change when the timer started";
    } else {
      timerButton.innerHTML = `<span class="timer-icon timer-icon--start"></span>Start`;
      timerButton.title = "Start timer";
    }
    if (running && tick === null) {
      tick = setInterval(renderTimer, 1000);
    } else if (!running && tick !== null) {
      clearInterval(tick);
      tick = null;
    }
  }

  timerButton.addEventListener("click", async () => {
    timerButton.disabled = true;
    try {
      const result = running ? await bridge.stopTimer({}) : await bridge.startTimer({});
      running = result.running;
      renderTimer();
      notifyChanged();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    } finally {
      timerButton.disabled = false;
    }
  });

  // For when the timer was started late: correct its start without stopping it.
  startEditButton.addEventListener("click", () => {
    if (running) openEditor(running);
  });

  let confirmDiscard: ReturnType<typeof setTimeout> | null = null;
  function resetDiscard() {
    if (confirmDiscard !== null) clearTimeout(confirmDiscard);
    confirmDiscard = null;
    discardButton.classList.remove("is-confirming");
    discardButton.title = "Discard timer";
  }

  discardButton.addEventListener("click", async () => {
    if (confirmDiscard === null) {
      discardButton.classList.add("is-confirming");
      discardButton.title = "Click again to discard the timer";
      confirmDiscard = setTimeout(resetDiscard, 3000);
      return;
    }
    resetDiscard();
    discardButton.disabled = timerButton.disabled = true;
    try {
      running = (await bridge.discardTimer({})).running;
      renderTimer();
      notifyChanged();
    } catch (error) {
      alert(error instanceof Error ? error.message : String(error));
    } finally {
      discardButton.disabled = timerButton.disabled = false;
    }
  });

  // ─── Entry list ────────────────────────────────────────────────────────

  async function loadEntries() {
    if (!enabled) return;
    const today = new Date();
    entries = await bridge.listEntries({
      startDate: isoDate(addDays(today, -(daysShown - 1))),
      // Entries can be planned ahead, so the list also shows the coming year.
      endDate: isoDate(addDays(today, DAYS_AHEAD)),
    });
    renderEntries();
  }

  // Days whose stack of entries is opened; all others show one card for the day.
  const expandedDays = new Set<string>();

  function renderEntries() {
    const byDay = new Map<string, TrackedEntry[]>();
    for (const entry of [...entries].sort((a, b) => b.start.localeCompare(a.start))) {
      const day = isoDate(new Date(entry.start));
      byDay.set(day, [...(byDay.get(day) ?? []), entry]);
    }

    list.replaceChildren();
    if (byDay.size === 0) {
      const empty = document.createElement("p");
      empty.className = "entries-empty";
      empty.textContent = `No entries in the last ${daysShown} days.`;
      list.append(empty);
    }
    for (const [day, dayEntries] of byDay) {
      const section = document.createElement("section");
      section.className = "group";
      const total = dayEntries.reduce((sum, entry) => sum + entryMs(entry), 0);
      const title = document.createElement("h2");
      title.className = "group-title entries-day";
      title.innerHTML = `<span></span><span class="entries-day-total"></span>`;
      title.children[0]!.textContent = dayHeading(day);
      title.children[1]!.textContent = formatDuration(total);
      const box = document.createElement("div");
      box.className = "group-box";
      const rows = dayEntries.map((entry) => {
        const row = entryRow(entry.start, entry.end, entryMs(entry));
        row.classList.toggle("is-running", entry.end === null);
        row.addEventListener("click", () => openEditor(entry));
        return row;
      });
      if (rows.length > 1) {
        // Several entries collapse into one card for the whole day, like a stack of cards.
        const first = dayEntries[dayEntries.length - 1]!;
        const last = dayEntries[0]!;
        const summary = entryRow(first.start, last.end, total);
        summary.classList.add("entry-stack-summary");
        summary.classList.toggle("is-running", last.end === null);
        const count = document.createElement("span");
        count.className = "entry-count";
        count.textContent = String(rows.length);
        summary.children[0]!.prepend(count);
        const setExpanded = (expanded: boolean) => {
          section.classList.toggle("is-collapsed", !expanded);
          summary.setAttribute("aria-expanded", String(expanded));
          for (const row of rows) row.hidden = !expanded;
        };
        setExpanded(expandedDays.has(day));
        summary.addEventListener("click", () => {
          if (expandedDays.has(day)) expandedDays.delete(day);
          else expandedDays.add(day);
          setExpanded(expandedDays.has(day));
        });
        section.classList.add("entry-stack");
        box.append(summary);
      }
      box.append(...rows);
      section.append(title, box);
      list.append(section);
    }
  }

  function entryRow(start: string, end: string | null, ms: number): HTMLButtonElement {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "row entry-row";
    row.innerHTML = `<span class="entry-span"></span><span class="entry-total"></span>`;
    let until = end ? formatTime(new Date(end)) : "now";
    // An entry that ends on a later day, e.g. overnight: "22:00 – 06:00 +1".
    const days = end ? daysBetween(new Date(start), new Date(end)) : 0;
    if (days > 0) until += ` +${days}`;
    row.children[0]!.textContent = `${formatTime(new Date(start))} – ${until}`;
    row.children[1]!.textContent = formatDuration(ms);
    return row;
  }

  moreButton.addEventListener("click", () => {
    daysShown += DAYS_PER_PAGE;
    void loadEntries();
  });
  el<HTMLButtonElement>("#add-entry").addEventListener("click", () => openEditor(null));
  // The app's sidebar button is a native one in the title bar, outside the page.
  let reportedSidebarButton = "";
  function reportSidebarButton() {
    if (alwaysShowEntries) return;
    const state = {
      visible: enabled && location.hash !== "#settings",
      open: sidebarOpen === true,
    };
    if (JSON.stringify(state) === reportedSidebarButton) return;
    reportedSidebarButton = JSON.stringify(state);
    void bridge.setSidebarButton(state).catch((error) => console.error(error));
  }
  window.addEventListener("hashchange", reportSidebarButton);
  window.addEventListener("toggle-entries", () => {
    sidebarOpen = !sidebarOpen;
    void bridge.setEntriesSidebar({ enabled: sidebarOpen });
    renderTimer();
    if (sidebarOpen) {
      daysShown = DAYS_PER_PAGE;
      void loadEntries().catch((error) => console.error(error));
    }
  });

  // ─── Editor ────────────────────────────────────────────────────────────

  function timeOn(input: HTMLInputElement, day = dateInput): Date | null {
    const time = parseTime(input.value);
    if (!time || !day.value) return null;
    const date = new Date(`${day.value}T00:00`);
    date.setHours(time.hours, time.minutes);
    return date;
  }

  /** Start and end as dates; the end is on its own date, which can be any later day. */
  function editedTimes(): { start: Date; end: Date | null } | null {
    const start = timeOn(startInput);
    if (!start) return null;
    if (!endInput.value.trim()) return { start, end: null };
    const end = timeOn(endInput, endDateInput.value ? endDateInput : dateInput);
    return end ? { start, end } : null;
  }

  /** An end time before the start on the same date means the next day, e.g. 22:00 – 06:00. */
  function rollOvernightEnd() {
    const times = editedTimes();
    if (!times?.end || endDateInput.value !== dateInput.value || times.end > times.start) return;
    endDateInput.value = isoDate(addDays(times.end, 1));
  }

  function updateDuration() {
    const times = editedTimes();
    if (times && !times.end) {
      durationLabel.textContent = editing?.end === null ? "Running" : "";
      return;
    }
    durationLabel.textContent =
      times?.end && times.end > times.start
        ? formatDuration(times.end.getTime() - times.start.getTime())
        : "";
  }

  function openEditor(entry: TrackedEntry | null) {
    editing = entry;
    const start = entry ? new Date(entry.start) : new Date(Date.now() - 60 * MINUTE);
    const end = entry ? (entry.end ? new Date(entry.end) : null) : new Date();
    dialogTitle.textContent =
      entry?.end === null ? "Running timer" : entry ? "Edit time entry" : "Add time entry";
    dateInput.value = isoDate(start);
    startDate = dateInput.value;
    endDateInput.value = isoDate(end ?? start);
    startInput.value = formatTime(start);
    endInput.value = end ? formatTime(end) : "";
    endInput.required = entry?.end !== null;
    deleteButton.hidden = entry === null;
    resetDelete();
    errorLabel.textContent = "";
    updateDuration();
    dialog.showModal();
    // Typing a time like "845" and pressing Enter is all it takes to correct the start.
    startInput.focus();
    startInput.select();
  }

  for (const input of [dateInput, endDateInput, startInput, endInput]) {
    input.addEventListener("input", updateDuration);
  }
  // Moving the start to another day moves the end along, so the entry keeps its length.
  let startDate = "";
  dateInput.addEventListener("change", () => {
    if (startDate && dateInput.value && endDateInput.value) {
      const shift = daysBetween(
        new Date(`${startDate}T00:00`),
        new Date(`${dateInput.value}T00:00`),
      );
      endDateInput.value = isoDate(addDays(new Date(`${endDateInput.value}T00:00`), shift));
    }
    startDate = dateInput.value;
    updateDuration();
  });
  // Shows a time typed as e.g. "930" the way the setting writes it; the arrow keys nudge it.
  for (const input of [startInput, endInput]) {
    input.title = "↑ ↓ changes it by a minute, with Shift by an hour";
    input.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      const date = timeOn(input);
      if (!date) return;
      event.preventDefault();
      const minutes = (event.shiftKey ? 60 : 1) * (event.key === "ArrowUp" ? 1 : -1);
      date.setMinutes(date.getMinutes() + minutes);
      input.value = formatTime(date);
      updateDuration();
    });
    input.addEventListener("blur", () => {
      const date = timeOn(input);
      if (date) input.value = formatTime(date);
      rollOvernightEnd();
      updateDuration();
    });
  }
  el<HTMLButtonElement>("#entry-cancel").addEventListener("click", () => dialog.close());

  async function run(action: () => Promise<unknown>) {
    errorLabel.textContent = "";
    saveButton.disabled = deleteButton.disabled = true;
    try {
      await action();
      dialog.close();
      notifyChanged();
    } catch (error) {
      errorLabel.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      saveButton.disabled = deleteButton.disabled = false;
    }
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    rollOvernightEnd();
    const times = editedTimes();
    if (!times) {
      errorLabel.textContent = "Enter times like 14:30 or 2:30 PM.";
      return;
    }
    if (times.end && times.end <= times.start) {
      errorLabel.textContent = "The end must be after the start.";
      return;
    }
    // Entries can be planned ahead, but a running timer has started already.
    if (!times.end && times.start.getTime() > Date.now() + MINUTE) {
      errorLabel.textContent = "A running timer can't start in the future.";
      return;
    }
    void run(() =>
      bridge.saveEntry({
        ...(editing ? { id: editing.id } : {}),
        start: times.start.toISOString(),
        end: times.end?.toISOString() ?? null,
      }),
    );
  });

  let confirmDelete: ReturnType<typeof setTimeout> | null = null;
  deleteButton.addEventListener("click", () => {
    if (!editing) return;
    const isTimer = editing.end === null;
    if (confirmDelete === null) {
      deleteButton.textContent = isTimer ? "Click again to discard" : "Click again to delete";
      deleteButton.classList.add("btn-danger-confirm");
      confirmDelete = setTimeout(resetDelete, 3000);
      return;
    }
    resetDelete();
    const id = editing.id;
    void run(async () => {
      if (isTimer) running = (await bridge.discardTimer({})).running;
      else await bridge.deleteEntry({ id });
    });
  });
  function resetDelete() {
    if (confirmDelete !== null) clearTimeout(confirmDelete);
    confirmDelete = null;
    deleteButton.textContent = editing?.end === null ? "Discard timer" : "Delete";
    deleteButton.classList.remove("btn-danger-confirm");
  }
  dialog.addEventListener("close", resetDelete);

  // ─── State ─────────────────────────────────────────────────────────────

  async function refresh() {
    try {
      enabled = (await bridge.getSetupState({})).tracking;
      running = enabled ? (await bridge.getTimer({})).running : null;
    } catch (error) {
      console.error("Loading the timer failed:", error);
    }
    if (!alwaysShowEntries && sidebarOpen === null) {
      sidebarOpen = await bridge
        .getEntriesSidebar({})
        .then(({ enabled }) => enabled)
        .catch(() => true);
    }
    renderTimer();
    if (entriesShown()) await loadEntries().catch((error) => console.error(error));
  }

  window.addEventListener("tracking-changed", () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void refresh();
  });

  renderTimer();
  void refresh();
  return { refresh };
}
