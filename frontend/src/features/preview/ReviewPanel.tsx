import { useState } from "react";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { translate, useT } from "../../lib/i18n";
import { logEntry } from "../../lib/store";
import type { TabProps } from "../../pages/WorkspacePage";
import { clock } from "./labels";
import { MODE_LABEL, TEST_CASES, bookingMode } from "./rule";
import { userTicket } from "./ticket";

const DIFF = `--- a/src/booking/rule.ts
+++ b/src/booking/rule.ts
@@ -1,9 +1,13 @@
 export type BookingMode = "direct" | "request" | "phone";
 
+export const DIRECT_MAX = 6;
+export const REQUEST_MAX = 12;
+
 export function bookingMode(guests: number): BookingMode {
-  if (guests < 6) return "direct";
-  return "request";
+  if (guests <= DIRECT_MAX) return "direct";
+  if (guests <= REQUEST_MAX) return "request";
+  return "phone";
 }`;

/** F09: tests, diff and the human approval of the preview. */
export function ReviewPanel({ project, update, me }: TabProps) {
  const [tab, setTab] = useState<"tests" | "diff">("tests");
  const [approved, setApproved] = useState<{ by: string; at: number } | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [sentKey, setSentKey] = useState("");
  const t = useT();

  const results = TEST_CASES.map((c) => {
    const actual = bookingMode(c.guests);
    return { ...c, actual, pass: actual === c.expected };
  });
  const passed = results.filter((r) => r.pass).length;

  const approve = () => {
    const at = Date.now();
    setApproved({ by: me, at });
    setSentKey("");
    update((p) => ({ ...p, log: [...p.log, logEntry(me, translate("{me} hat die Vorschau freigegeben", { me }), "freigabe")] }));
  };

  const requestFix = () => {
    const ticket = userTicket(
      project,
      translate("Korrektur: {text}", { text: reason.trim().slice(0, 60) }),
      translate("Korrektur aus der Abnahme der Vorschau.\n\n{text}", { text: reason.trim() }),
    );
    update((p) => ({
      ...p,
      tickets: [...p.tickets, ticket],
      log: [...p.log, logEntry(me, translate("{me} hat eine Korrektur angefordert ({key})", { me, key: ticket.key }), "freigabe")],
    }));
    setSentKey(ticket.key);
    setApproved(null);
    setAsking(false);
    setReason("");
  };

  return (
    <section className="card review">
      <header className="review__head">
        <h3>{t("Abnahme")}</h3>
        <span className={`badge ${passed === results.length ? "badge--ok" : "badge--danger"}`}>
          <T k="{n}/{total} Tests grün" vars={{ n: passed, total: results.length }} />
        </span>
      </header>

      <div className="seg">
        <button className={tab === "tests" ? "seg--on" : ""} onClick={() => setTab("tests")}>
          <Icon name="bug_report" size={15} /> <T k="Tests" />
        </button>
        <button className={tab === "diff" ? "seg--on" : ""} onClick={() => setTab("diff")}>
          <Icon name="account_tree" size={15} /> Diff
        </button>
      </div>

      {tab === "tests" ? (
        <ul className="tests">
          {results.map((r) => (
            <li key={r.guests} className={r.pass ? "tests--pass" : "tests--fail"}>
              <span className="tests__icon">{r.pass ? "✓" : "✗"}</span>
              <span className="tests__name">
                {r.guests === 1 ? t("1 Gast") : t("{n} Gäste", { n: r.guests })} → {t(MODE_LABEL[r.expected])}
                {r.note && <span className="tests__note">{t(r.note)}</span>}
              </span>
              {!r.pass && <span className="small">{t("ist: {mode}", { mode: t(MODE_LABEL[r.actual]) })}</span>}
            </li>
          ))}
          <li className="tests__file small muted">{t("tests/booking.spec.ts, live gegen rule.ts ausgeführt")}</li>
        </ul>
      ) : (
        <pre className="diff">
          {DIFF.split("\n").map((line, i) => {
            const cls = line.startsWith("@@")
              ? "diff--hunk"
              : line.startsWith("+++") || line.startsWith("---")
                ? "diff--file"
                : line.startsWith("+")
                  ? "diff--add"
                  : line.startsWith("-")
                    ? "diff--del"
                    : "";
            return (
              <div key={i} className={cls}>
                {line || " "}
              </div>
            );
          })}
        </pre>
      )}

      {approved && (
        <div className="review__ok">
          <Icon name="check_circle" size={18} />
          <span>
            {t("Freigegeben von")} <b>{approved.by}</b> {t("um {time} Uhr", { time: clock(approved.at) })}
          </span>
        </div>
      )}
      {sentKey && (
        <div className="review__fix">
          <Icon name="flag" size={18} />
          <span>
            {t("Korrektur als")} <b>{sentKey}</b> {t("im Backlog angelegt")}
          </span>
        </div>
      )}

      {asking ? (
        <div className="review__ask">
          <div className="field">
            <textarea
              autoFocus
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("Was muss korrigiert werden?")}
            />
          </div>
          <div className="row">
            <button className="btn btn--sm btn--ghost" onClick={() => setAsking(false)}>
              <T k="Abbrechen" />
            </button>
            <button className="btn btn--sm btn--primary" disabled={!reason.trim()} onClick={requestFix}>
              <T k="Korrektur senden" />
            </button>
          </div>
        </div>
      ) : (
        <div className="review__actions">
          <button className="btn btn--ok" onClick={approve} disabled={!!approved}>
            <Icon name="check_circle" size={16} /> <T k="Freigeben" />
          </button>
          <button className="btn" onClick={() => setAsking(true)}>
            <Icon name="autorenew" size={16} /> <T k="Korrektur anfordern" />
          </button>
        </div>
      )}
    </section>
  );
}
