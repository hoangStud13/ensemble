import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";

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

interface Props {
  label: string;
  pos: { top: number; left: number };
  onClose: () => void;
  onCreate: (wish: string) => void;
}

/** F08: describe a change for the selected element, by voice or by click. */
export function PointSpeakPopover({ label, pos, onClose, onCreate }: Props) {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [hint, setHint] = useState("");
  const rec = useRef<Recognition | null>(null);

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
      setHint("Spracherkennung wird in diesem Browser nicht unterstützt – bitte Wunsch eintippen.");
      return;
    }
    const r = new Ctor();
    r.lang = "de-AT";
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
      setHint("Mikrofon nicht verfügbar – bitte Wunsch eintippen.");
    };
    rec.current = r;
    setHint("");
    r.start();
  };

  return (
    <div className="ps-pop" style={{ top: pos.top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
      <div className="ps-pop__head">
        <span className="ps-pop__target">
          <Icon name="ads_click" size={16} />
          {label}
        </span>
        <button className="ps-pop__close" onClick={onClose} aria-label="Schließen">
          ×
        </button>
      </div>
      <div className="field">
        <textarea
          autoFocus
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Was soll sich ändern?"
        />
      </div>
      <div className="ps-pop__chips">
        {QUICK.map((q) => (
          <button key={q} className={`chip ${text === q ? "chip--on" : ""}`} onClick={() => setText(q)}>
            {q}
          </button>
        ))}
      </div>
      {hint && <p className="small muted">{hint}</p>}
      <div className="ps-pop__actions">
        <button className={`btn btn--sm mic ${listening ? "mic--on" : ""}`} onClick={toggleMic}>
          <Icon name="ear_sound" size={16} />
          {listening ? "Hört zu…" : "Sprechen"}
        </button>
        <button className="btn btn--sm btn--primary" disabled={!text.trim()} onClick={() => onCreate(text.trim())}>
          Als Ticket anlegen
        </button>
      </div>
    </div>
  );
}
