import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { T } from "../../components/T";
import { getLang, useT } from "../../lib/i18n";

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type RecognitionCtor = new () => Recognition;

function speechCtor(): RecognitionCtor | undefined {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const QUICK = ["Text ändern", "Farbe ändern", "Größer", "Entfernen"];

/** Where to open, in px relative to the stage: below the element, or above it if there is no room. */
export interface PopoverPos {
  left: number;
  /** Top edge when opened below the element. */
  top: number;
  /** Bottom edge when opened above the element. */
  above: number;
  /** Visible part of the canvas: the popover should stay between these. */
  minTop: number;
  maxBottom: number;
}

interface Props {
  label: string;
  pos: PopoverPos;
  onClose: () => void;
  onCreate: (wish: string) => void;
}

/** F08: describe a change for the selected element, by voice or by click. */
export function PointSpeakPopover({ label, pos, onClose, onCreate }: Props) {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState("");
  const rec = useRef<Recognition | null>(null);
  const t = useT();
  const boxRef = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(pos.top);

  // Open above the element when it would otherwise run under the tool dock.
  useLayoutEffect(() => {
    const h = boxRef.current?.offsetHeight ?? 0;
    const fitsBelow = pos.top + h <= pos.maxBottom;
    const fitsAbove = pos.above - h >= pos.minTop;
    setTop(!fitsBelow && fitsAbove ? pos.above - h : pos.top);
  }, [pos]);

  useEffect(() => () => rec.current?.stop(), []);

  const toggleMic = () => {
    if (listening) {
      rec.current?.stop();
      setListening(false);
      return;
    }
    const Ctor = speechCtor();
    setListening(true);
    if (!Ctor) {
      setHint(t("Spracherkennung wird in diesem Browser nicht unterstützt. Bitte Wunsch eintippen."));
      return;
    }
    const r = new Ctor();
    r.lang = getLang() === "en" ? "en-GB" : "de-AT";
    r.interimResults = false;
    r.onresult = (e) => {
      const said = Array.from(e.results)
        .map((res) => res[0]?.transcript ?? "")
        .join(" ");
      setText((t) => (t ? `${t} ${said}` : said));
    };
    r.onend = () => setListening(false);
    r.onerror = () => {
      setListening(false);
      setHint(t("Mikrofon nicht verfügbar. Bitte Wunsch eintippen."));
    };
    rec.current = r;
    setHint("");
    r.start();
  };

  return (
    <div className="ps-pop" ref={boxRef} style={{ top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
      <div className="ps-pop__head">
        <span className="ps-pop__target">
          <Icon name="ads_click" size={16} />
          {label}
        </span>
        <button className="ps-pop__close" onClick={onClose} aria-label={t("Schließen")}>
          ×
        </button>
      </div>
      <div className="field">
        <textarea
          autoFocus
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("Was soll sich ändern?")}
        />
      </div>
      <div className="ps-pop__chips">
        {QUICK.map((key) => {
          const q = t(key);
          return (
            <button key={key} className={`chip ${text === q ? "chip--on" : ""}`} onClick={() => setText(q)}>
              <T k={key} />
            </button>
          );
        })}
      </div>
      {hint && <p className="small muted">{hint}</p>}
      <div className="ps-pop__actions">
        <button className={`btn btn--sm mic ${listening ? "mic--on" : ""}`} onClick={toggleMic}>
          <Icon name="ear_sound" size={16} />
          <T k={listening ? "Hört zu…" : "Sprechen"} />
        </button>
        <button className="btn btn--sm btn--primary" disabled={!text.trim()} onClick={() => onCreate(text.trim())}>
          <T k="Als Ticket anlegen" />
        </button>
      </div>
    </div>
  );
}
