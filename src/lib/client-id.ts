export function getOrCreateClientId(): string {
  if (typeof window === "undefined") return "";
  const STORAGE_KEY = "kinosfera_viewer_id_v1";
  let existing = window.localStorage.getItem(STORAGE_KEY);
  if (!existing) {
    existing =
      "viewer_" +
      Math.random().toString(36).slice(2, 10) +
      "_" +
      Date.now().toString(36);
    window.localStorage.setItem(STORAGE_KEY, existing);
  }
  return existing;
}

export function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs <= 0) return `${mins} мин`;
  if (mins === 0) return `${hrs} ч`;
  return `${hrs} ч ${mins} мин`;
}

export function formatVotes(votes: number): string {
  if (votes >= 1000000) {
    return `${(votes / 1000000).toFixed(1)} млн`;
  }
  if (votes >= 1000) {
    return `${Math.round(votes / 1000)}K`;
  }
  return String(votes);
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}
