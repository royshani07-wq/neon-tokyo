import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { OneScreen } from "@hatch/space-sdk/client";
import { api } from "./api";
import { NeonGame, type HudState, type RunStats, type UpgradeChoice } from "./game/engine";
import { sound } from "./game/audio";

type Screen = "menu" | "playing" | "upgrade" | "paused" | "over";

const fmt = (n: number) => n.toLocaleString("he-IL");
const fmtTime = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

// ---- inline icons ----
function Icon({ path, className = "h-5 w-5" }: { path: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
      strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}
const I = {
  play: "M6 4.5v15l13-7.5z",
  pause: "M7 4h3.5v16H7zM13.5 4H17v16h-3.5z",
  sound: "M4 9v6h4l5 4V5L8 9H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  mute: "M4 9v6h4l5 4V5L8 9H4zM16 9l6 6M22 9l-6 6",
  restart: "M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5",
  home: "M3 11l9-8 9 8M5.5 9.5V21h13V9.5",
  trophy: "M7 4h10v5a5 5 0 0 1-10 0zM7 5H4a3 3 0 0 0 3.2 5M17 5h3a3 3 0 0 1-3.2 5M12 14v3M8.5 21h7M12 17v4",
  heart: "M12 20.5C6 16.5 3 13.3 3 9.6A4.8 4.8 0 0 1 12 6a4.8 4.8 0 0 1 9 3.6c0 3.7-3 6.9-9 10.9z",
  zap: "M13 2L4.5 13.5H11L9.5 22 19 10h-6.5z",
  shield: "M12 3l7 2.5V11c0 5-3 8.2-7 10-4-1.8-7-5-7-10V5.5z",
  crosshair: "M12 3v4M12 17v4M3 12h4M17 12h4M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  wind: "M3 8h10a3 3 0 1 0-3-3M2 12.5h15a3 3 0 1 1-3 3M3 17h7",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  gauge: "M4 14a8 8 0 1 1 16 0M12 14l4.5-4.5M4 18h16",
  bullet: "M12 3v10M8.5 7L12 3l3.5 4M9 21h6M12 13v8",
  mag: "M8 3h8v13a4 4 0 0 1-8 0zM8 8h8M8 12h8",
  heal: "M12 5v14M5 12h14",
  skull: "M12 3a8 8 0 0 1 8 8c0 3-1.6 4.8-3.5 5.8V21h-9v-4.2C5.6 15.8 4 14 4 11a8 8 0 0 1 8-8zM9 12h.01M15 12h.01",
};

const UPGRADE_ICONS: Record<string, string> = {
  damage: I.bullet, rate: I.zap, multi: I.layers, pierce: I.crosshair,
  speed: I.wind, hp: I.heart, dash: I.gauge, mag: I.mag, crit: I.crosshair, heal: I.heal,
};

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<NeonGame | null>(null);
  const submittedRef = useRef(false);
  const queryClient = useQueryClient();

  const [screen, setScreen] = useState<Screen>("menu");
  const screenRef = useRef<Screen>("menu");
  screenRef.current = screen;
  const [hud, setHud] = useState<HudState | null>(null);
  const [banner, setBanner] = useState<{ wave: number; boss: boolean; key: number } | null>(null);
  const [choices, setChoices] = useState<UpgradeChoice[]>([]);
  const [clearedWave, setClearedWave] = useState(0);
  const [stats, setStats] = useState<RunStats | null>(null);
  const [isNewBest, setIsNewBest] = useState(false);
  const [muted, setMuted] = useState(sound.muted);

  const leaderboard = useQuery({
    queryKey: ["leaderboard"],
    queryFn: () => api.getLeaderboard({}),
  });

  const submit = useMutation({
    mutationFn: (s: RunStats) => api.submitScore({ score: s.score, wave: s.wave, kills: s.kills }),
    onSuccess: (res) => {
      setIsNewBest(res.isBest);
      void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
    },
    onError: () => {},
  });
  const submitRef = useRef(submit.mutate);
  submitRef.current = submit.mutate;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const game = new NeonGame(canvas, {
      onHud: (h) => setHud(h),
      onWaveStart: (wave, boss) => setBanner({ wave, boss, key: Date.now() }),
      onUpgrade: (c, waveCleared) => {
        setChoices(c);
        setClearedWave(waveCleared);
        setScreen("upgrade");
      },
      onGameOver: (s) => {
        setStats(s);
        setScreen("over");
        if (!submittedRef.current) {
          submittedRef.current = true;
          submitRef.current(s);
        }
      },
      onPauseChange: (paused) => {
        if (paused) setScreen("paused");
        else if (screenRef.current === "paused") setScreen("playing");
      },
    });
    gameRef.current = game;
    return () => {
      game.destroy();
      gameRef.current = null;
    };
  }, []);

  const startGame = useCallback(() => {
    sound.unlock();
    submittedRef.current = false;
    setIsNewBest(false);
    setStats(null);
    gameRef.current?.startRun();
    setScreen("playing");
  }, []);

  const toMenu = useCallback(() => {
    gameRef.current?.toMenu();
    setScreen("menu");
    void queryClient.invalidateQueries({ queryKey: ["leaderboard"] });
  }, [queryClient]);

  const pickUpgrade = useCallback((id: string) => {
    gameRef.current?.applyUpgrade(id);
    setScreen("playing");
  }, []);

  const toggleMute = useCallback(() => {
    sound.unlock();
    const next = !sound.muted;
    sound.setMuted(next);
    setMuted(next);
  }, []);

  // Number keys pick upgrades.
  useEffect(() => {
    if (screen !== "upgrade") return;
    const onKey = (e: KeyboardEvent) => {
      const idx = ["1", "2", "3"].indexOf(e.key);
      const choice = choices[idx];
      if (choice) pickUpgrade(choice.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, choices, pickUpgrade]);

  const best = leaderboard.data?.best ?? 0;
  const top = leaderboard.data?.top ?? [];
  const inGame = screen === "playing" || screen === "paused" || screen === "upgrade";

  return (
    <OneScreen>
      <OneScreen.Fill className="relative overflow-hidden bg-[#070812] text-[#e8f4ff]" >
        <div dir="rtl" className="absolute inset-0">
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="זירת המשחק" />

          {/* ---------- HUD ---------- */}
          {inGame && hud && (
            <div className="pointer-events-none absolute inset-x-0 top-0 pt-safe">
              <div className="flex items-start justify-between gap-3 px-3 pt-2 sm:px-5 sm:pt-3">
                {/* HP */}
                <div className="w-[7.5rem] shrink-0 sm:w-48">
                  <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-[#ffb3d1]">
                    <Icon path={I.heart} className="h-3.5 w-3.5 text-[#ff2e88]" />
                    <span>חיים</span>
                    <span className="font-arcade text-[#e8f4ff]" dir="ltr">{hud.hp}/{hud.maxHp}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full border border-white/20 bg-black/60">
                    <div
                      className="h-full rounded-full transition-[width] duration-200"
                      style={{
                        width: `${Math.max(0, (hud.hp / hud.maxHp) * 100)}%`,
                        background: hud.hp <= hud.maxHp * 0.3
                          ? "linear-gradient(90deg,#ff2222,#ff6b35)"
                          : "linear-gradient(90deg,#ff2e88,#ff7ab8)",
                        boxShadow: "0 0 12px rgba(255,46,136,0.8)",
                      }}
                    />
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
                    {hud.shield01 > 0 && (
                      <span className="flex items-center gap-1 rounded-full border border-[#22d3ee]/50 bg-[#22d3ee]/15 px-2 py-0.5 text-[11px] font-bold text-[#a5f3fc]">
                        <Icon path={I.shield} className="h-3 w-3" /> מגן
                      </span>
                    )}
                    {hud.overdrive01 > 0 && (
                      <span className="flex items-center gap-1 rounded-full border border-[#ffb020]/50 bg-[#ffb020]/15 px-2 py-0.5 text-[11px] font-bold text-[#fde68a]">
                        <Icon path={I.zap} className="h-3 w-3" /> אוברדרייב
                      </span>
                    )}
                  </div>
                </div>

                {/* Score */}
                <div className="flex min-w-0 flex-1 flex-col items-center">
                  <div className="font-arcade text-2xl font-black leading-none text-white [text-shadow:0_0_18px_rgba(34,211,238,0.75)] sm:text-3xl" dir="ltr">
                    {fmt(hud.score)}
                  </div>
                  {hud.comboMult > 1 ? (
                    <div className="mt-1 flex flex-col items-center">
                      <span className="font-arcade text-sm font-bold text-[#ffb020] [text-shadow:0_0_12px_rgba(255,176,32,0.9)]" dir="ltr">
                        ×{hud.comboMult} קומבו
                      </span>
                      <div className="mt-0.5 h-1 w-16 overflow-hidden rounded-full bg-black/60">
                        <div className="h-full bg-[#ffb020]" style={{ width: `${hud.combo01 * 100}%` }} />
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 text-[11px] font-semibold text-[#8b93b8]">ניקוד</div>
                  )}
                  {hud.boss01 !== null && (
                    <div className="mt-2 w-48 sm:w-64">
                      <div className="mb-0.5 flex items-center justify-center gap-1 text-[11px] font-black tracking-widest text-[#ff8080]">
                        <Icon path={I.skull} className="h-3.5 w-3.5" /> הבוס
                      </div>
                      <div className="h-2.5 overflow-hidden rounded-full border border-[#ff4444]/50 bg-black/70">
                        <div className="h-full bg-gradient-to-l from-[#ff2222] to-[#ff7a45] transition-[width] duration-150"
                          style={{ width: `${hud.boss01 * 100}%`, boxShadow: "0 0 14px rgba(255,50,50,0.9)" }} />
                      </div>
                    </div>
                  )}
                </div>

                {/* Wave + buttons */}
                <div className="flex shrink-0 flex-col items-end">
                  <div className="flex items-center gap-2">
                    <div className="whitespace-nowrap text-left">
                      <div className="text-sm font-black leading-tight">
                        גל <span className="font-arcade">{hud.wave}</span>
                      </div>
                      <div className="text-[11px] font-semibold text-[#8b93b8]">
                        נותרו: <span className="font-arcade text-[#e8f4ff]">{hud.enemiesLeft}</span>
                      </div>
                    </div>
                    <div className="pointer-events-auto flex gap-1.5">
                      <button type="button" aria-label={muted ? "הפעל סאונד" : "השתק סאונד"} onClick={toggleMute}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/50 text-[#a5f3fc] backdrop-blur-sm active:scale-95">
                        <Icon path={muted ? I.mute : I.sound} />
                      </button>
                      <button type="button" aria-label="השהה משחק" onClick={() => gameRef.current?.setPaused(true)}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/50 text-[#a5f3fc] backdrop-blur-sm active:scale-95">
                        <Icon path={I.pause} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Ammo + dash (bottom start) */}
          {inGame && hud && (
            <div className="pointer-events-none absolute bottom-0 start-0 pb-safe">
              <div className="px-4 pb-4 sm:px-6">
                <div className="flex items-end gap-2" dir="ltr">
                  <span className={`font-arcade text-3xl font-black leading-none ${hud.ammo === 0 ? "text-[#ff4444]" : "text-white"} [text-shadow:0_0_14px_rgba(34,211,238,0.6)]`}>
                    {hud.ammo}
                  </span>
                  <span className="font-arcade pb-0.5 text-sm text-[#8b93b8]">/ {hud.magSize}</span>
                </div>
                <div className="mt-1.5 h-1.5 w-28 overflow-hidden rounded-full bg-black/60">
                  <div className="h-full bg-[#22d3ee] transition-[width] duration-100"
                    style={{ width: `${hud.reloading01 > 0 ? hud.reloading01 * 100 : (hud.ammo / hud.magSize) * 100}%` }} />
                </div>
                <div className="mt-1 text-[11px] font-bold text-[#8b93b8]">
                  {hud.reloading01 > 0 ? "טוען…" : "תחמושת"}
                </div>
                <div className="mt-2.5 flex items-center gap-2">
                  <span className={`text-[11px] font-black ${hud.dash01 >= 1 ? "text-[#22d3ee]" : "text-[#5b6285]"}`}>דאש</span>
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-black/60">
                    <div className={`h-full ${hud.dash01 >= 1 ? "bg-[#22d3ee] shadow-[0_0_10px_rgba(34,211,238,0.9)]" : "bg-[#3d4a7a]"}`}
                      style={{ width: `${hud.dash01 * 100}%` }} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Touch dash button */}
          {screen === "playing" && (
            <button type="button" aria-label="דאש"
              onPointerDown={(e) => { e.preventDefault(); gameRef.current?.dash(); }}
              className="bottom-safe-offset-20 absolute end-5 hidden h-[76px] w-[76px] items-center justify-center rounded-full border-2 border-[#22d3ee]/70 bg-[#22d3ee]/15 text-[#a5f3fc] backdrop-blur-sm active:bg-[#22d3ee]/35 [@media(pointer:coarse)]:flex">
              <Icon path={I.wind} className="h-8 w-8" />
            </button>
          )}

          {/* Wave banner */}
          {banner && screen === "playing" && (
            <div key={banner.key} className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="animate-wave-banner text-center">
                {banner.boss ? (
                  <>
                    <div className="text-5xl font-black text-[#ff4444] [text-shadow:0_0_34px_rgba(255,40,40,0.9)] sm:text-7xl">בוס!</div>
                    <div className="mt-2 text-base font-bold text-[#ffb3b3]">גל {banner.wave} — תיזהר מהמטחים</div>
                  </>
                ) : (
                  <>
                    <div className="neon-cyan text-5xl font-black text-[#a5f3fc] sm:text-7xl">גל {banner.wave}</div>
                    <div className="mt-2 text-base font-bold text-[#c7d2fe]">הם באים מכל הכיוונים</div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ---------- MENU ---------- */}
          {screen === "menu" && (
            <div className="absolute inset-0 overflow-y-auto bg-gradient-to-b from-[#070812]/30 via-transparent to-[#070812]/88">
              <div className="mx-auto flex min-h-full w-full max-w-2xl flex-col items-center justify-center px-5 py-8 pt-safe pb-safe text-center">
                <div className="animate-rise">
                  <div className="font-arcade text-[11px] font-bold tracking-[0.55em] text-[#22d3ee] neon-cyan" dir="ltr">
                    NEO TOKYO ARENA
                  </div>
                  <h1 className="neon-title animate-flicker mt-2 text-6xl font-black leading-none text-[#ff5ca8] sm:text-8xl">
                    ניאון טוקיו
                  </h1>
                  <p className="mx-auto mt-4 max-w-md text-base font-medium leading-relaxed text-[#c7d2fe]">
                    לילה גשום, רחובות ניאון, וגלים של רחפנים שלא עוצרים.
                    שורדים כמה שאפשר — ומשדרגים בין גל לגל.
                  </p>
                </div>

                {best > 0 && (
                  <div className="animate-rise mt-5 flex items-center gap-2 rounded-full border border-[#ffb020]/40 bg-[#ffb020]/10 px-4 py-1.5 text-sm font-bold text-[#fde68a]" style={{ animationDelay: "0.08s" }}>
                    <Icon path={I.trophy} className="h-4 w-4" />
                    שיא אישי: <span className="font-arcade" dir="ltr">{fmt(best)}</span>
                  </div>
                )}

                <button type="button" onClick={startGame}
                  className="animate-rise animate-pulse-glow group mt-7 flex items-center gap-3 rounded-2xl bg-gradient-to-l from-[#ff2e88] to-[#ff5c39] px-10 py-4 text-2xl font-black text-white transition-transform active:scale-95"
                  style={{ animationDelay: "0.14s" }}>
                  <Icon path={I.play} className="h-7 w-7 transition-transform group-hover:scale-110" />
                  צא לקרב
                </button>

                <div className="animate-rise mt-8 grid w-full grid-cols-2 gap-2.5 text-right sm:grid-cols-4" style={{ animationDelay: "0.2s" }}>
                  {[
                    { color: "#ff2e88", shape: "polygon(100% 50%, 0 0, 22% 50%, 0 100%)", name: "רודף", desc: "מהיר, בא במגע" },
                    { color: "#ffb020", shape: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)", name: "יורה", desc: "שומר מרחק ויורה" },
                    { color: "#ff6b35", shape: "polygon(100% 50%, 0 15%, 18% 50%, 0 85%)", name: "עוקץ", desc: "מזנק עליך פתאום" },
                    { color: "#a855f7", shape: "polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%)", name: "טנק", desc: "ענק, מתפצל במותו" },
                  ].map((e) => (
                    <div key={e.name} className="rounded-2xl border border-white/10 bg-black/45 p-3 backdrop-blur-sm">
                      <div className="mb-2 h-6 w-6" style={{ background: e.color, clipPath: e.shape, filter: `drop-shadow(0 0 7px ${e.color})` }} />
                      <div className="text-sm font-black">{e.name}</div>
                      <div className="text-xs font-medium text-[#8b93b8]">{e.desc}</div>
                    </div>
                  ))}
                </div>

                <div className="animate-rise mt-5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[13px] font-semibold text-[#aab4dd]" style={{ animationDelay: "0.26s" }}>
                  <span className="hidden [@media(pointer:fine)]:inline"><b className="text-white">WASD</b> תנועה · <b className="text-white">עכבר</b> כיוון וירי · <b className="text-white">Shift</b> דאש · <b className="text-white">R</b> טעינה</span>
                  <span className="[@media(pointer:fine)]:hidden">ג׳ויסטיק שמאלי — תנועה · ימני — כיוון וירי · כפתור הרוח — דאש</span>
                </div>

                {top.length > 0 && (
                  <div className="animate-rise mt-6 w-full max-w-sm rounded-2xl border border-white/10 bg-black/45 p-4 backdrop-blur-sm" style={{ animationDelay: "0.32s" }}>
                    <div className="mb-2 flex items-center justify-center gap-2 text-sm font-black text-[#fde68a]">
                      <Icon path={I.trophy} className="h-4 w-4" /> טבלת שיאים
                    </div>
                    <ol className="space-y-1">
                      {top.slice(0, 5).map((row, i) => (
                        <li key={row.id} className="flex items-center justify-between text-sm">
                          <span className="font-bold text-[#8b93b8]">#{i + 1}</span>
                          <span className="font-arcade font-bold" dir="ltr">{fmt(row.score)}</span>
                          <span className="text-xs text-[#8b93b8]">גל {row.wave} · {row.kills} הריגות</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                <button type="button" aria-label={muted ? "הפעל סאונד" : "השתק סאונד"} onClick={toggleMute}
                  className="mt-6 flex items-center gap-2 rounded-full border border-white/15 bg-black/50 px-4 py-2 text-sm font-bold text-[#a5f3fc] active:scale-95">
                  <Icon path={muted ? I.mute : I.sound} className="h-4 w-4" />
                  {muted ? "סאונד כבוי" : "סאונד דולק"}
                </button>
              </div>
            </div>
          )}

          {/* ---------- UPGRADE ---------- */}
          {screen === "upgrade" && (
            <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-[#05060f]/72 px-4 py-6 backdrop-blur-[3px]">
              <div className="w-full max-w-2xl text-center">
                <div className="animate-rise">
                  <div className="neon-cyan text-4xl font-black text-[#a5f3fc] sm:text-5xl">גל {clearedWave} הושלם!</div>
                  <p className="mt-2 text-base font-semibold text-[#c7d2fe]">בחר שדרוג אחד לפני הגל הבא</p>
                </div>
                <div className="mt-6 grid gap-3 sm:grid-cols-3">
                  {choices.map((choice, i) => (
                    <button key={choice.id} type="button" onClick={() => pickUpgrade(choice.id)}
                      aria-label={`שדרוג: ${choice.title} — ${choice.desc}`}
                      className="animate-rise group rounded-3xl border border-[#22d3ee]/25 bg-gradient-to-b from-[#141834]/95 to-[#0b0d22]/95 p-5 text-right shadow-[0_0_28px_rgba(34,211,238,0.12)] transition-all hover:-translate-y-1 hover:border-[#ff2e88]/60 hover:shadow-[0_0_36px_rgba(255,46,136,0.35)] active:scale-[0.97]"
                      style={{ animationDelay: `${0.08 + i * 0.09}s` }}>
                      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ff2e88]/15 text-[#ff7ab8] shadow-[inset_0_0_0_1px_rgba(255,46,136,0.4)] transition-transform group-hover:scale-110">
                        <Icon path={UPGRADE_ICONS[choice.icon] ?? I.zap} className="h-6 w-6" />
                      </div>
                      <div className="text-lg font-black leading-tight">{choice.title}</div>
                      <div className="mt-1 text-sm font-medium leading-snug text-[#aab4dd]">{choice.desc}</div>
                      <div className="mt-3 flex items-center justify-between">
                        {choice.stacks > 0 ? (
                          <span className="flex gap-1" aria-label={`כבר נבחר ${choice.stacks} פעמים`}>
                            {Array.from({ length: choice.stacks }).map((_, s) => (
                              <span key={s} className="h-1.5 w-3.5 rounded-full bg-[#ffb020]" />
                            ))}
                          </span>
                        ) : <span />}
                        <span className="font-arcade hidden text-xs text-[#5b6285] [@media(pointer:fine)]:inline">{i + 1}</span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ---------- PAUSED ---------- */}
          {screen === "paused" && (
            <div className="absolute inset-0 flex items-center justify-center bg-[#05060f]/70 px-4 backdrop-blur-[3px]">
              <div className="animate-rise w-full max-w-xs text-center">
                <div className="neon-cyan text-5xl font-black text-[#a5f3fc]">מושהה</div>
                <div className="mt-7 flex flex-col gap-2.5">
                  <button type="button" onClick={() => gameRef.current?.setPaused(false)}
                    className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#ff2e88] to-[#ff5c39] px-6 py-3.5 text-lg font-black text-white active:scale-95">
                    <Icon path={I.play} /> המשך קרב
                  </button>
                  <button type="button" onClick={startGame}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-black/55 px-6 py-3 text-base font-bold text-[#e8f4ff] active:scale-95">
                    <Icon path={I.restart} className="h-4.5 w-4.5" /> התחל מחדש
                  </button>
                  <button type="button" onClick={toggleMute}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-black/55 px-6 py-3 text-base font-bold text-[#e8f4ff] active:scale-95">
                    <Icon path={muted ? I.mute : I.sound} className="h-4.5 w-4.5" /> {muted ? "הפעל סאונד" : "השתק סאונד"}
                  </button>
                  <button type="button" onClick={toMenu}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-black/55 px-6 py-3 text-base font-bold text-[#e8f4ff] active:scale-95">
                    <Icon path={I.home} className="h-4.5 w-4.5" /> תפריט ראשי
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ---------- GAME OVER ---------- */}
          {screen === "over" && stats && (
            <div className="absolute inset-0 overflow-y-auto bg-gradient-to-b from-[#1a0512]/55 via-[#05060f]/72 to-[#05060f]/92">
              <div className="mx-auto flex min-h-full w-full max-w-lg flex-col items-center justify-center px-5 py-8 pt-safe pb-safe text-center">
                <div className="animate-rise">
                  <div className="text-6xl font-black leading-none text-[#ff4444] [text-shadow:0_0_38px_rgba(255,40,40,0.85)] sm:text-7xl">
                    נפלת בקרב
                  </div>
                  <p className="mt-3 text-base font-semibold text-[#c7d2fe]">
                    הגשם ממשיך לרדת על טוקיו… אבל איזה סיבוב זה היה.
                  </p>
                </div>

                {isNewBest && (
                  <div className="animate-rise mt-5 flex items-center gap-2 rounded-full border border-[#ffb020]/60 bg-[#ffb020]/15 px-5 py-2 text-base font-black text-[#fde68a] shadow-[0_0_28px_rgba(255,176,32,0.4)]" style={{ animationDelay: "0.1s" }}>
                    <Icon path={I.trophy} /> שיא חדש!
                  </div>
                )}

                <div className="animate-rise mt-6" style={{ animationDelay: "0.16s" }}>
                  <div className="text-xs font-bold tracking-widest text-[#8b93b8]">ניקוד סופי</div>
                  <div className="font-arcade text-6xl font-black leading-tight text-white [text-shadow:0_0_30px_rgba(34,211,238,0.8)]" dir="ltr">
                    {fmt(stats.score)}
                  </div>
                </div>

                <div className="animate-rise mt-5 grid w-full grid-cols-4 gap-2.5" style={{ animationDelay: "0.22s" }}>
                  {[
                    { label: "גל", value: String(stats.wave) },
                    { label: "הריגות", value: fmt(stats.kills) },
                    { label: "זמן", value: fmtTime(stats.timeSec) },
                    { label: "קומבו מקס", value: `×${Math.min(8, 1 + Math.floor(stats.bestCombo / 6))}` },
                  ].map((s) => (
                    <div key={s.label} className="rounded-2xl border border-white/10 bg-black/50 px-2 py-3 backdrop-blur-sm">
                      <div className="font-arcade text-xl font-black" dir="ltr">{s.value}</div>
                      <div className="mt-0.5 text-[11px] font-bold text-[#8b93b8]">{s.label}</div>
                    </div>
                  ))}
                </div>

                <div className="animate-rise mt-7 flex w-full flex-col gap-2.5 sm:flex-row" style={{ animationDelay: "0.28s" }}>
                  <button type="button" onClick={startGame}
                    className="animate-pulse-glow flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#ff2e88] to-[#ff5c39] px-6 py-4 text-xl font-black text-white active:scale-95">
                    <Icon path={I.restart} className="h-6 w-6" /> שחק שוב
                  </button>
                  <button type="button" onClick={toMenu}
                    className="flex items-center justify-center gap-2 rounded-2xl border border-white/15 bg-black/55 px-6 py-4 text-lg font-bold text-[#e8f4ff] active:scale-95">
                    <Icon path={I.home} /> תפריט
                  </button>
                </div>

                {top.length > 0 && (
                  <div className="animate-rise mt-6 w-full max-w-sm rounded-2xl border border-white/10 bg-black/45 p-4 backdrop-blur-sm" style={{ animationDelay: "0.34s" }}>
                    <div className="mb-2 flex items-center justify-center gap-2 text-sm font-black text-[#fde68a]">
                      <Icon path={I.trophy} className="h-4 w-4" /> טבלת שיאים
                    </div>
                    <ol className="space-y-1">
                      {top.slice(0, 5).map((row, i) => (
                        <li key={row.id} className={`flex items-center justify-between text-sm ${row.score === stats.score ? "font-black text-[#fde68a]" : ""}`}>
                          <span className="font-bold text-[#8b93b8]">#{i + 1}</span>
                          <span className="font-arcade font-bold" dir="ltr">{fmt(row.score)}</span>
                          <span className="text-xs text-[#8b93b8]">גל {row.wave} · {row.kills} הריגות</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </OneScreen.Fill>
    </OneScreen>
  );
}
