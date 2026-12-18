import type { Room as LiveRoom } from "livekit-client";

interface Options {
  code: string;
  handle: (command: Record<string, unknown>) => object;
  status: (message: string) => void;
  failed: (message: string, needsCode?: boolean) => void;
  blocked: (play: () => Promise<void>) => void;
}

export function startSession({ code, handle, status, failed, blocked }: Options) {
  const request = new AbortController();
  let room: LiveRoom | undefined;
  let worker = "";
  let ready = false;
  let published = false;
  let reconnecting = false;
  let stopped = false;
  const audio = new Set<HTMLMediaElement>();
  const replies = new Map<string, string>();
  const timeout = window.setTimeout(() => fail("Der Sprachagent antwortet nicht. Läuft der Python-Dienst?"), 45000);

  function showState() {
    if (stopped) return;
    if (reconnecting) return status("Verbindung wird wiederhergestellt …");
    if (!published) return status("Mikrofon wird aktiviert …");
    if (!ready) return status("Mikrofon aktiv · PM-Agent verbindet sich …");
    clearTimeout(timeout);
    status("Der PM-Agent hört zu · Englisch");
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timeout);
    request.abort();
    for (const element of audio) {
      element.pause();
      element.srcObject = null;
      element.remove();
    }
    audio.clear();
    void room?.disconnect();
  }

  function fail(message: string, needsCode = false) {
    if (stopped) return;
    stop();
    failed(message, needsCode);
  }

  async function connect() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      return fail("Für das Mikrofon bitte HTTPS oder localhost verwenden.");
    }
    const response = await fetch("/api/voice/session", {
      method: "POST", signal: request.signal,
      headers: { "X-Ensemble-Voice": "1", "X-Voice-Code": code },
    });
    const data = await response.json();
    if (!response.ok) return fail(data.error || "Sprachsitzung nicht verfügbar.", response.status === 401);

    const { Room, RoomEvent, Track } = await import("livekit-client");
    if (stopped) return;
    const active = room = new Room();
    active.registerRpcMethod("ensemble.board", async ({ callerIdentity, payload, requestId }) => {
      const sender = active.remoteParticipants.get(callerIdentity);
      if (stopped || !sender?.isAgent || (worker && worker !== callerIdentity)) {
        return JSON.stringify({ error: "Unauthorized participant." });
      }
      try {
        const previous = replies.get(requestId);
        if (previous !== undefined) return previous;
        const input = JSON.parse(payload);
        if (!worker && input.action !== "context") throw new Error("Missing session context.");
        worker = callerIdentity;
        if (input.action === "ready") {
          ready = true;
          showState();
          return "{}";
        }
        if ((!ready || !published || reconnecting) && input.action !== "context" && input.action !== "lookup") {
          return JSON.stringify({error:"Please wait for the session to start."});
        }
        const result = JSON.stringify(handle(input));
        replies.set(requestId, result);
        if (replies.size > 100) replies.delete(replies.keys().next().value!);
        return result;
      } catch (e) {
        return JSON.stringify({ error: e instanceof Error ? e.message : "Invalid command." });
      }
    });
    active.on(RoomEvent.TrackSubscribed, (track, _, participant) => {
      if (stopped || track.kind !== Track.Kind.Audio || !participant.isAgent) return;
      const element = track.attach();
      audio.add(element);
      document.body.appendChild(element);
      element.play().catch(() => {
        if (!stopped) blocked(() => active.startAudio());
      });
    });
    active.on(RoomEvent.TrackUnsubscribed, (track) => {
      for (const element of track.detach()) {
        audio.delete(element);
        element.remove();
      }
    });
    active.on(RoomEvent.ParticipantDisconnected, p => {
      if (p.identity === worker) fail("Der PM-Agent hat die Sitzung beendet.");
    });
    active.on(RoomEvent.Disconnected, () => fail("Verbindung beendet. Bitte erneut starten."));
    active.on(RoomEvent.Reconnecting, () => { reconnecting = true; showState(); });
    active.on(RoomEvent.Reconnected, () => { reconnecting = false; showState(); });
    status("Verbindung mit LiveKit …");
    await active.connect(data.url, data.token, { rtcConfig: { iceTransportPolicy: "relay" } });
    if (stopped) return void active.disconnect();
    showState();
    const publication = await active.localParticipant.setMicrophoneEnabled(true);
    if (stopped) {
      publication?.track?.stop();
      return void active.disconnect();
    }
    if (!publication) return fail("Kein Mikrofon verfügbar.");
    published = true;
    showState();
  }

  void Promise.resolve().then(() => { if (!stopped) return connect(); }).catch((e) => {
    if (e?.name === "NotAllowedError") fail("Mikrofonzugriff verweigert. Bitte im Browser erlauben.");
    else if (e?.name === "NotFoundError") fail("Kein Mikrofon gefunden.");
    else fail("Verbindung fehlgeschlagen. Prüfe Backend, LiveKit und Mikrofon.");
  });
  return stop;
}
