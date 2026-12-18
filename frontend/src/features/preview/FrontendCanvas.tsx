import { useT } from "../../lib/i18n";
import { Glyph } from "./glyphs";
import { FRAME } from "./mock";

export function FrontendCanvas({ playing, comment, threadCount }: { playing: boolean; threadCount: number; comment: () => void }) {
  const t = useT();
  return (
    <>
      <div className="ws-meta">
        <span>{t(FRAME.label)}</span>
        <span className="ws-mono">{FRAME.size}</span>
      </div>

      <div className="ws-frame" data-theme-exempt="">
        <div className="fj-nav">
          <span className="fj-brand">FJORD</span>
          <span className="fj-links">
            Kaffee <span>Abos</span> <span>Über uns</span>
          </span>
          <span className="fj-shop">Shop</span>
        </div>

        <div className="fj-hero" data-area="hero">
          <div className="fj-hero__text">
            <p className="fj-kicker">Neu: Winterröstung</p>
            <h1>Kaffee, langsam geröstet am Nordmeer.</h1>
            <p className="fj-lead">Kleine Chargen, faire Bohnen, frisch zu dir nach Hause.</p>
            <span className="fj-cta">Jetzt probieren</span>
          </div>
          <div className="fj-hero__art">
            <svg width="120" height="110" viewBox="0 0 120 110" fill="none" stroke="#8A5A2B" strokeWidth="4" strokeLinecap="round" aria-hidden="true">
              <path d="M20 44h70v26a30 30 0 0 1-30 30h-10a30 30 0 0 1-30-30z" />
              <path d="M90 52h8a12 12 0 0 1 0 24h-10" />
              <path d="M42 30c0-8 8-8 8-16M58 30c0-8 8-8 8-16" />
            </svg>
          </div>
          {!playing && <><button type="button" onClick={comment} className="ws-pin fj-hero__pin" aria-label={t("Kommentar-Thread mit {n} Beiträgen öffnen", {n: threadCount})}>
            {threadCount}
          </button>
          <span className="ws-ai-hint">
            <Glyph.Sparkle size={12} />
            {t(FRAME.aiHint)}
          </span></>}
        </div>

        <div className="fj-cards">
          <div className="fj-card">
            <b>Röstung</b>
            <span>Jede Woche frisch, in Tromsø.</span>
          </div>
          <div className="fj-card">
              <b>Abo</b>
            <span>Alle 2 Wochen, jederzeit pausieren.</span>
          </div>
          <div className="fj-card">
            <b>Versand</b>
            <span>Klimaneutral ab 25 €.</span>
          </div>
        </div>

        <div className="fj-foot">© Fjord Coffee · Impressum · Datenschutz</div>
      </div>

    </>
  );
}
