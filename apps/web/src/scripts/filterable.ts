/**
 * Filters for the long server-rendered lists (players, teams). A `form[data-list-filter]` names
 * the table it filters; each row carries `data-search` (text the search box matches) and
 * `data-appearances` (space-separated "tournament:year:region[:role]" tokens). A row is shown when
 * its text matches and one appearance matches every chosen filter, so "LCK" and "MSI" find teams
 * that went to an MSI as an LCK team. The state is kept in the URL query, so a filtered view can be
 * shared. Without JavaScript the form stays hidden and the whole table shows.
 */

const FIELDS = ["q", "role", "region", "tournament", "from", "to"] as const;
type Field = (typeof FIELDS)[number];
type State = Partial<Record<Field, string>>;

interface Row {
  row: HTMLTableRowElement;
  text: string;
  appearances: { tournament: string; year: number; region: string; role: string }[];
}

/** Lower case without accents, so "e" finds "É" and "lee" finds "Lee". */
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function parseAppearances(tokens: string): Row["appearances"] {
  return tokens
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const [tournament = "", year = "", region = "", role = ""] = token.split(":");
      return { tournament, year: Number(year), region, role };
    });
}

/** Whether a row with `text` and `appearances` passes the filters in `state`. */
export function matches(state: State, text: string, appearances: Row["appearances"]): boolean {
  const words = fold(state.q ?? "")
    .split(/\s+/)
    .filter(Boolean);
  if (!words.every((word) => text.includes(word))) return false;
  if (!state.role && !state.region && !state.tournament && !state.from && !state.to) return true;
  let from = Number(state.from) || -Infinity;
  let to = Number(state.to) || Infinity;
  if (from > to) [from, to] = [to, from];
  return appearances.some(
    (a) =>
      (!state.role || a.role === state.role) &&
      (!state.region || a.region === state.region) &&
      (!state.tournament || a.tournament === state.tournament) &&
      a.year >= from &&
      a.year <= to,
  );
}

function enhance(form: HTMLFormElement): void {
  const table = document.getElementById(form.dataset.listFilter ?? "");
  const body = table instanceof HTMLTableElement ? table.tBodies[0] : undefined;
  if (!body) return;
  const noun = form.dataset.noun ?? "rows";
  const count = form.querySelector<HTMLElement>("[data-filter-count]");
  const rows: Row[] = [...body.rows].map((row) => ({
    row,
    text: fold(row.dataset.search ?? row.textContent ?? ""),
    appearances: parseAppearances(row.dataset.appearances ?? ""),
  }));
  const control = (name: Field) =>
    form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement | null;

  const state = (): State =>
    Object.fromEntries(
      FIELDS.flatMap((name) => {
        const value = control(name)?.value.trim();
        return value ? [[name, value]] : [];
      }),
    );

  const apply = (): void => {
    const current = state();
    let shown = 0;
    for (const { row, text, appearances } of rows) {
      const visible = matches(current, text, appearances);
      row.hidden = !visible;
      if (visible) shown += 1;
    }
    if (count) {
      const format = (n: number) => n.toLocaleString("en");
      count.textContent =
        shown === rows.length
          ? `${format(rows.length)} ${noun}`
          : `${format(shown)} of ${format(rows.length)} ${noun}`;
    }
    const url = new URL(location.href);
    for (const name of FIELDS) {
      if (current[name]) url.searchParams.set(name, current[name]);
      else url.searchParams.delete(name);
    }
    history.replaceState(history.state, "", url);
  };

  // A shared link's filters; values the page doesn't offer are ignored.
  const params = new URLSearchParams(location.search);
  for (const name of FIELDS) {
    const element = control(name);
    const value = params.get(name);
    if (!element || value === null) continue;
    if (element instanceof HTMLSelectElement) {
      if ([...element.options].some((option) => option.value === value)) element.value = value;
    } else {
      element.value = value;
    }
  }

  form.addEventListener("input", apply);
  form.addEventListener("change", apply);
  form.addEventListener("submit", (event) => event.preventDefault());
  // `reset` fires before the controls are cleared.
  form.addEventListener("reset", () => setTimeout(apply));
  form.hidden = false;
  apply();
}

export function enhanceListFilters(): void {
  document.querySelectorAll<HTMLFormElement>("form[data-list-filter]").forEach(enhance);
}
