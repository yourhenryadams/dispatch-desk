import { useRef, useState } from "react";
import type { CsvIssue } from "../domain/csv.ts";
import type { DeskController } from "../desk/useDesk.ts";

type Props = {
  desk: DeskController;
};

export function DataPanel({ desk }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [resetArmed, setResetArmed] = useState(false);
  const [loading, setLoading] = useState(false);

  return (
    <section className="data-panel" id="data-panel">
      <div className="wrap data-grid">
        <div>
          <h2>File</h2>
          <p className="support">Import or export the outreach columns. The file stays on this machine.</p>
          <div className="button-row">
            <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()}>
              Import CSV
            </button>
            <button type="button" className="btn btn-ghost" onClick={desk.exportCsv}>
              Export CSV
            </button>
            <input
              ref={fileRef}
              className="visually-hidden"
              type="file"
              accept=".csv,text/csv"
              aria-label="Choose an outreach CSV"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                void file.text().then((text) => desk.importText(text));
              }}
            />
          </div>
          {desk.importIssues.length > 0 ? <IssueList issues={desk.importIssues} /> : null}
        </div>
        <div>
          <h2>Demo</h2>
          {resetArmed ? (
            <div className="confirm" role="alertdialog" aria-labelledby="reset-title">
              <h3 id="reset-title">Reset demo data?</h3>
              <p>This replaces the screen with a fresh set of fictional shops. A database on disk is not deleted.</p>
              <div className="button-row">
                <button type="button" className="btn btn-ghost" onClick={() => setResetArmed(false)}>
                  Keep current data
                </button>
                <button
                  type="button"
                  className="btn btn-amber"
                  onClick={() => {
                    setResetArmed(false);
                    desk.resetDemo();
                  }}
                >
                  Reset demo data
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-ghost" onClick={() => setResetArmed(true)}>
              Reset demo data
            </button>
          )}
        </div>
        <div>
          <h2>Local bridge</h2>
          <p className="support">
            Point this at the bridge on your machine. Saves go back only when that process was started with --write.
          </p>
          <label className="field" htmlFor="bridge-url">
            Bridge URL
            <input
              id="bridge-url"
              type="url"
              inputMode="url"
              placeholder="http://127.0.0.1:8787"
              value={desk.snapshot.bridgeUrl}
              onChange={(event) => desk.setBridgeUrl(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-amber"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              void desk.loadBridge(desk.snapshot.bridgeUrl).finally(() => setLoading(false));
            }}
          >
            {loading ? "Reading the bridge..." : "Load from bridge"}
          </button>
        </div>
      </div>
    </section>
  );
}

function IssueList({ issues }: { issues: readonly CsvIssue[] }) {
  return (
    <div className="issues" role="alert">
      <p>{issues.length === 1 ? "1 row needs a look." : `${issues.length} rows need a look.`}</p>
      <ul>
        {issues.slice(0, 6).map((issue) => (
          <li key={`${issue.line}-${issue.message}`}>
            Line {issue.line}: {issue.message}
          </li>
        ))}
      </ul>
    </div>
  );
}
