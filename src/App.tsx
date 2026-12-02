import { DataPanel } from "./components/DataPanel.tsx";
import { FleetView } from "./components/FleetView.tsx";
import { LeadDrawer } from "./components/LeadDrawer.tsx";
import { PipelineView } from "./components/PipelineView.tsx";
import { TodayView } from "./components/TodayView.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { useDesk } from "./desk/useDesk.ts";

export default function App() {
  const desk = useDesk();

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <TopBar
        view={desk.view}
        mode={desk.snapshot.mode}
        dataOpen={desk.dataOpen}
        onView={desk.setView}
        onToggleData={() => desk.setDataOpen((open) => !open)}
      />
      <p className="toast" role="status" aria-live="polite">
        {desk.toast}
      </p>
      {desk.dataOpen ? <DataPanel desk={desk} /> : null}
      <main id="main" className="wrap">
        {desk.view === "today" ? <TodayView desk={desk} /> : null}
        {desk.view === "fleet" ? <FleetView desk={desk} /> : null}
        {desk.view === "pipeline" ? <PipelineView desk={desk} /> : null}
      </main>
      <footer className="site-footer">
        <div className="wrap footer-inner">
          <p>Washougal, WA.</p>
          <a href="https://columbiatradedesk.com">columbiatradedesk.com</a>
        </div>
      </footer>
      <LeadDrawer desk={desk} />
    </>
  );
}
