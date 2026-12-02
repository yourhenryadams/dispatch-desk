import { modeLabel } from "../domain/copy.ts";
import type { DataMode } from "../domain/types.ts";
import type { DeskView } from "../desk/useDesk.ts";

const LINKS: { id: DeskView; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "fleet", label: "Fleet" },
  { id: "pipeline", label: "Pipeline" },
];

type Props = {
  view: DeskView;
  mode: DataMode;
  dataOpen: boolean;
  onView: (view: DeskView) => void;
  onToggleData: () => void;
};

export function TopBar({ view, mode, dataOpen, onView, onToggleData }: Props) {
  return (
    <div className="mast">
      <header className="topbar">
        <div className="wrap topbar-inner">
          <a className="brand" href="#today" onClick={() => onView("today")}>
            <img src={`${import.meta.env.BASE_URL}mark.svg`} width="36" height="36" alt="" />
            <span className="wordmark">
              <span className="wordmark-name">Dispatch Desk</span>
              <span className="wordmark-by">Columbia Trade Desk</span>
            </span>
          </a>
          <p className={`mode mode-${mode}`}>
            <span className="mode-dot" aria-hidden="true" />
            {modeLabel(mode)}
          </p>
        </div>
      </header>
      <nav className="tabbar" aria-label="Desk">
        <div className="tabbar-rail">
          {LINKS.map((link) => (
            <button
              key={link.id}
              type="button"
              className="tab"
              aria-current={view === link.id ? "page" : undefined}
              onClick={() => onView(link.id)}
            >
              {link.label}
            </button>
          ))}
          <button
            type="button"
            className="tab"
            aria-expanded={dataOpen}
            aria-pressed={dataOpen}
            aria-controls="data-panel"
            onClick={onToggleData}
          >
            Data
          </button>
        </div>
      </nav>
    </div>
  );
}
