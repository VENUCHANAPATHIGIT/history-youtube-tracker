import React, { useState, useEffect, useRef, useCallback } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDoc, setDoc, onSnapshot, runTransaction } from "firebase/firestore";
import { auth, db } from "./firebase.js";
import FlowPlanner from "./FlowPlanner.jsx";
import SchedulePage from "./SchedulePage.jsx";
import EnvPromptGenerator from "./EnvPromptGenerator.jsx";
import ScenePromptGenerator from "./ScenePromptGenerator.jsx";
import VideoPromptGenerator from "./VideoPromptGenerator.jsx";
import logoUrl from "./assets/logo.png";

const PHASES = [
  { n: 1, label: "Topic Generator" },
  { n: 2, label: "Script generation" },
  { n: 3, label: "Environment Prompts" },
  { n: 4, label: "Scene Image Prompts" },
  { n: 5, label: "Image-to-Video Prompts" },
  { n: 6, label: "Video Editing" },
  { n: 7, label: "Metadata" },
  { n: 8, label: "Thumbnail" },
];

const emptyPhases = () => ({ 1: "pending", 2: "pending", 3: "pending", 4: "pending", 5: "pending", 6: "pending", 7: "pending", 8: "pending" });

// DiceBear Notionists provides stable, illustrated profile avatars without storing image files.
const accountAvatar = (account) => account.avatarUrl?.trim() || `https://api.dicebear.com/11.x/notionists/svg?seed=${encodeURIComponent(account.id || account.name || "channel")}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`;

const collectSearchableText = (value) => {
  if (value == null) return "";
  if (["string", "number", "boolean"].includes(typeof value)) return String(value);
  if (Array.isArray(value)) return value.map(collectSearchableText).join(" ");
  if (typeof value === "object") return Object.values(value).map(collectSearchableText).join(" ");
  return "";
};

// Animation Channel Content has its own six-step production workflow and separate data.
const ANIMATION_PHASES = [
  { n: 1, label: "Script & Speech" },
  { n: 2, label: "Animation Generated" },
];
const TRACKER_VARIANTS = {
  history: {
    collection: "tracker",
    eyebrow: "HISTORY YOUTUBE CONTENT · PRODUCTION LEDGER",
    heading: "Expedition Log",
    backupPrefix: "history-youtube-content-backup",
    phases: PHASES,
  },
  animation: {
    collection: "animationTracker",
    eyebrow: "ANIMATION CHANNEL · PRODUCTION LEDGER",
    heading: "Animation Channel Content",
    backupPrefix: "animation-channel-backup",
    phases: ANIMATION_PHASES,
    yesNoPhases: false,
  },
};

const seedState = (variant = "history") => {
  const now = Date.now();
  const mk = (p) => Object.assign({ 1: "pending", 2: "pending", 3: "skipped", 4: "pending", 5: "pending", 6: "pending", 7: "pending", 8: "pending", 9: "pending", 10: "pending" }, p); // old 10-phase shape; migrateTopics converts it
  return {
    accounts: [
      { id: "a1", name: "Account 1", note: "" },
      { id: "a2", name: "Account 2", note: "" },
      { id: "a3", name: "Account 3", note: "" },
    ],
    topics: variant === "animation" ? [] : migrateTopics([
      { id: "t1", name: "Nalanda Palm-Leaf Texts", accounts: ["a1"], phases: mk({ 1: "done", 2: "done", 4: "done", 5: "done", 6: "done" }), source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "Phase 7/8 pending.", updated: now },
      { id: "t2", name: "Baghdad Battery", accounts: ["a2"], phases: mk({ 1: "done", 2: "done", 4: "done", 5: "done", 6: "done", 7: "done", 8: "done" }), source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "Full pipeline complete.", updated: now },
      { id: "t3", name: "Iron Pillar of Delhi", accounts: ["a3"], phases: mk({ 1: "done", 2: "done", 4: "done", 5: "done", 6: "done", 7: "done", 8: "done" }), source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "Full package compiled.", updated: now },
      { id: "t4", name: "Antikythera Mechanism", accounts: ["a1"], phases: mk({ 1: "done", 2: "done", 4: "done", 5: "done", 6: "done", 7: "done", 8: "done" }), source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "Full pipeline complete.", updated: now },
      { id: "t5", name: "Seven Wonders of the Modern World", accounts: ["a2"], phases: mk({ 1: "done", 2: "active" }), source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "30-scene script came in short of runtime target.", updated: now },
      { id: "t6", name: "Bermuda Triangle", accounts: ["a3"], phases: mk({ 1: "done", 2: "active" }), source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "", updated: now },
    ]),
  };
};

function cyclePhase(status) {
  if (status === "pending" || !status) return "active";
  if (status === "active") return "done";
  if (status === "done") return "skipped";
  return "pending";
}
function phaseColor(status) {
  if (status === "done") return "#4C9A5B";
  if (status === "active") return "#D9A73B";
  if (status === "skipped") return "#8C5A3C";
  return "transparent";
}
function timeAgo(ts) {
  const diff = Math.max(0, Date.now() - ts);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// Automatically mark animation topics as uploaded once their scheduled upload
// date (the Upload Schedule's completionDate field) is earlier than today.
// The transaction preserves all other topic fields and records the scheduled
// date as uploadedDate so the calendar moves the topic into Published.
async function autoMarkPastScheduledAnimationTopics(ref) {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  return runTransaction(db, async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists()) return [];
    const data = snap.data();
    let changed = false;
    const topics = (data.topics || []).map((topic) => {
      const scheduledDate = topic.completionDate || "";
      const isPastScheduledDate = !topic.uploaded && /^\d{4}-\d{2}-\d{2}$/.test(scheduledDate) && scheduledDate < todayKey;
      if (!isPastScheduledDate) return topic;
      changed = true;
      return { ...topic, uploaded: true, uploadedDate: scheduledDate, updated: Date.now() };
    });
    if (changed) transaction.set(ref, { ...data, topics });
    return topics;
  });
}

// Brings older saved topics up to the current shape: single `account` -> `accounts`
// array, and adds uploaded/uploadDetails if missing. Safe to run on already-migrated data.
function migrateTopics(topics, keepPhases = false, isAnimation = false) {
  return (topics || []).map((t) => {
    const next = { ...t };
    if (!next.accounts) {
      next.accounts = next.account ? [next.account] : [];
    }
    if (next.uploaded === undefined) next.uploaded = false;
    if (!next.uploadDetails) next.uploadDetails = { link: "", publishDate: "", notes: "" };
    if (next.claudeChat === undefined) next.claudeChat = "";
    if (next.uploadedDate === undefined) next.uploadedDate = "";
    if (next.completed === undefined) next.completed = false;
    if (next.ytShortCreated === undefined) next.ytShortCreated = false;
    if (next.ytMetadataCreated === undefined) next.ytMetadataCreated = false;
    if (next.ytThumbnailCreated === undefined) next.ytThumbnailCreated = false;
    if (next.scheduleTime === undefined) next.scheduleTime = "";
    // Animation workflow schema 4 combines Script + Speech into one phase.
    // Existing Script and Speech progress is merged without losing completed work.
    if (isAnimation && next.animationPhaseSchema !== 4) {
      const old = next.phases || {};
      const mergeScriptSpeech = (script, speech) => {
        const a = script || "pending";
        const b = speech || "pending";
        if (["done", "skipped"].includes(a) && ["done", "skipped"].includes(b)) return "done";
        if (["done", "skipped", "active"].includes(a) || ["done", "skipped", "active"].includes(b)) return "active";
        return "pending";
      };
      if (next.animationPhaseSchema === 3 || next.animationPhaseSchema === 2 || next.animationPhaseSchema === 1) {
        next.videoEditStatus = next.videoEditStatus || (next.animationPhaseSchema === 2 ? old[4] : "pending") || "pending";
        next.phases = { 1: mergeScriptSpeech(old[1], old[2]), 2: old[3] || "pending" };
      } else {
        // Legacy tracker records: old phase 2 represented script and old phase 6 animation.
        next.videoEditStatus = next.videoEditStatus || "pending";
        next.phases = { 1: mergeScriptSpeech(old[2], "pending"), 2: old[6] || "pending" };
      }
      next.animationPhaseSchema = 4;
    }
    // One-time remap from the old 10-phase list to the new 8-phase list, keeping progress.
    if (!isAnimation && !keepPhases && next.phaseSchema !== 2) {
      const old = next.phases || {};
      const g = (n) => old[n] || "pending";
      next.phases = { 1: g(1), 2: g(2), 3: g(4), 4: g(5), 5: g(6), 6: g(8), 7: g(7), 8: next.ytThumbnailCreated ? "done" : "pending" };
      next.phaseSchema = 2;
    }
    return next;
  });
}

// ---------------- Login screen ----------------
function LoginScreen({ theme = "dark", onToggleTheme = () => {} }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err) {
      setError("Sign-in failed — check email/password.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`studio-login-screen theme-${theme}`}>
      <button type="button" className="studio-login-theme-toggle" onClick={onToggleTheme}>{theme === "dark" ? "☼ Light mode" : "☾ Dark mode"}</button>
      <form className="studio-login-card" onSubmit={submit} style={{ width: 320, textAlign: "center" }}>
        <div style={{ fontSize: 11, letterSpacing: "2.5px", color: "#5C8A80", marginBottom: 6 }}>HISTORY YOUTUBE CONTENT</div>
        <h1 style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 22, marginBottom: 4 }}>Sign in to your ledger</h1>
        <p style={{ color: "#8FA5B3", fontSize: 13, marginBottom: 22 }}>Same login on every device keeps data in sync.</p>
        <input
          type="email"
          placeholder="Email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={{ width: "100%", marginBottom: 10, padding: 10, background: "#14212B", border: "1px solid #33475A", color: "#E9E1CC", borderRadius: 4 }}
        />
        <input
          type="password"
          placeholder="Password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          style={{ width: "100%", marginBottom: 10, padding: 10, background: "#14212B", border: "1px solid #33475A", color: "#E9E1CC", borderRadius: 4 }}
        />
        <button
          type="submit"
          disabled={busy}
          style={{ width: "100%", background: "#C9A54B", color: "#FFFFFF", border: "none", borderRadius: 4, padding: 10, fontWeight: 600 }}
        >
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <div style={{ color: "#C98C6E", fontSize: 12, marginTop: 10, minHeight: 16 }}>{error}</div>
      </form>
    </div>
  );
}

// ---------------- Main tracker ----------------
function Tracker({ user, focusTopicId, onFocusConsumed, variant = "history" }) {
  const cfg = TRACKER_VARIANTS[variant] || TRACKER_VARIANTS.history;
  const isAnimation = variant === "animation";
  const yesNo = !!cfg.yesNoPhases; // yes/no step style instead of the status dots
  const PHASES = cfg.phases; // shadows the history list for everything inside this page
  const emptyPhases = () => Object.fromEntries(PHASES.map((p) => [p.n, "pending"]));
  const [state, setState] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [filterAccount, setFilterAccount] = useState("all");
  const [filterTopic, setFilterTopic] = useState("all");
  const [filterCompleted, setFilterCompleted] = useState("all");
  const [filterUploaded, setFilterUploaded] = useState("all");
  const [bulkTopicText, setBulkTopicText] = useState("");
  const [bulkTopicMessage, setBulkTopicMessage] = useState("");
  const [selectedTopicIds, setSelectedTopicIds] = useState([]);
  const [bulkPhase, setBulkPhase] = useState("");
  const [bulkTargetDate, setBulkTargetDate] = useState("");
  const [bulkUploadStatus, setBulkUploadStatus] = useState("");
  const [bulkApplyMessage, setBulkApplyMessage] = useState("");
  const [phaseValidationMessage, setPhaseValidationMessage] = useState("");
  const [accountDropdownOpen, setAccountDropdownOpen] = useState({});
  const [phasesSidebarOpen, setPhasesSidebarOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(true);
  const [trackerDetail, setTrackerDetail] = useState(null); // {type:"phase",n} | {type:"all"|"done"|"progress"}
  const [boardView, setBoardView] = useState("board");
  const [boardSearch, setBoardSearch] = useState("");
  const [boardPriority, setBoardPriority] = useState("all");
  const [topicStatusFilter, setTopicStatusFilter] = useState("all");
  const [filterPhase, setFilterPhase] = useState("all");
  const [topicSort, setTopicSort] = useState("recent");
  const [savedTopicViews, setSavedTopicViews] = useState(() => { try { return JSON.parse(localStorage.getItem(`vh-topic-views:${user.uid}:${variant}`) || "[]"); } catch { return []; } });
  const [selectedSavedView, setSelectedSavedView] = useState("");
  const [draggedTopicId, setDraggedTopicId] = useState(null);
  const [dragOverColumn, setDragOverColumn] = useState(null);

  useEffect(() => {
    if (focusTopicId) {
      setFilterTopic(focusTopicId);
      setFilterAccount("all");
      onFocusConsumed && onFocusConsumed();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusTopicId]);
  const [uploadModalTopicId, setUploadModalTopicId] = useState(null);
  const [activeTopicDrawerId, setActiveTopicDrawerId] = useState(null);
  const [saveState, setSaveState] = useState("synced");
  const [syncFlash, setSyncFlash] = useState("");
  const saveTimer = useRef(null);
  const suppressNextSnapshot = useRef(false);
  const docRef = useRef(doc(db, "users", user.uid, cfg.collection, "main"));

  useEffect(() => {
    let unsub;
    (async () => {
      const snap = await getDoc(docRef.current);
      if (snap.exists()) {
        const data = snap.data();
        if (isAnimation) data.topics = await autoMarkPastScheduledAnimationTopics(docRef.current);
        data.topics = migrateTopics(data.topics, isAnimation, isAnimation);
        setState(data);
      } else {
        const seed = seedState(variant);
        await setDoc(docRef.current, seed);
        setState(seed);
      }
      setLoaded(true);

      unsub = onSnapshot(docRef.current, async (snap2) => {
        if (suppressNextSnapshot.current) {
          suppressNextSnapshot.current = false;
          return;
        }
        if (snap2.exists()) {
          try {
            const data2 = snap2.data();
            if (isAnimation) data2.topics = await autoMarkPastScheduledAnimationTopics(docRef.current);
            data2.topics = migrateTopics(data2.topics, isAnimation, isAnimation);
            setState(data2);
            setSyncFlash("updated from another device");
            setTimeout(() => setSyncFlash(""), 2500);
          } catch (error) {
            console.error("Could not refresh animation topics after Firestore update:", error);
            // Keep the snapshot data visible even if the automatic date check fails.
            const fallbackData = snap2.data();
            fallbackData.topics = migrateTopics(fallbackData.topics, isAnimation, isAnimation);
            setState(fallbackData);
          }
        }
      });
    })();
    return () => unsub && unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try { localStorage.setItem(`vh-topic-views:${user.uid}:${variant}`, JSON.stringify(savedTopicViews)); } catch { /* optional local preference */ }
  }, [savedTopicViews, user.uid, variant]);

  useEffect(() => {
    if (!loaded || !state) return;
    clearTimeout(saveTimer.current);
    setSaveState("saving…");
    saveTimer.current = setTimeout(async () => {
      suppressNextSnapshot.current = true;
      await setDoc(docRef.current, state);
      setSaveState("synced");
    }, 400);
    return () => clearTimeout(saveTimer.current);
  }, [state, loaded]);

  const updateTopic = useCallback((id, patch) => {
    setState((s) => ({
      ...s,
      topics: s.topics.map((t) => (t.id === id ? { ...t, ...patch, updated: Date.now() } : t)),
    }));
  }, []);

  const togglePhase = (topic, n) => {
    // Animation Generated is controlled exclusively by Daily Planner task status.
    if (isAnimation && n === 2) return;
    const cur = topic.phases[n] || "pending";
    const isTurningOff = cur === "done";

    // Enforce the workflow order: a phase can only be started/completed after
    // every earlier phase is resolved. This applies to both tracker variants.
    if (!isTurningOff) {
      const blocker = PHASES.find((p) => p.n < n && !["done", "skipped"].includes(topic.phases?.[p.n] || "pending"));
      if (blocker) {
        setPhaseValidationMessage(`Complete ${blocker.n}. ${blocker.label} first. The next phase will then become available automatically.`);
        return;
      }
    }

    setPhaseValidationMessage("");
    if (yesNo) {
      updateTopic(topic.id, { phases: { ...topic.phases, [n]: cur === "done" ? "pending" : "done" } });
      return;
    }
    const next = cyclePhase(cur);
    const nextPhases = { ...topic.phases, [n]: next };
    updateTopic(topic.id, isAnimation && n === 7 ? { phases: nextPhases, uploaded: next === "done" } : { phases: nextPhases });
  };

  // Jira-style Kanban movement. Dropping a topic into a phase column makes
  // that phase the first unfinished phase; earlier phases are resolved and
  // later phases are reset. Moving to Done resolves every phase.
  const moveTopicToPhase = (topicId, target) => {
    const topic = state.topics.find((item) => item.id === topicId);
    if (!topic) return;
    const nextPhases = { ...(topic.phases || {}) };
    if (target === "done") {
      PHASES.forEach((phase) => { nextPhases[phase.n] = "done"; });
    } else {
      const targetNumber = Number(target);
      PHASES.forEach((phase) => {
        const currentStatus = nextPhases[phase.n] || "pending";
        if (phase.n < targetNumber) nextPhases[phase.n] = currentStatus === "skipped" ? "skipped" : "done";
        else if (phase.n === targetNumber) nextPhases[phase.n] = "pending";
        else nextPhases[phase.n] = "pending";
      });
    }
    const isDone = target === "done";
    updateTopic(topicId, {
      phases: nextPhases,
      ...(isAnimation && PHASES.length === 7 ? { uploaded: isDone } : {}),
    });
    setPhaseValidationMessage(
      isDone
        ? `Moved “${topic.name}” to All phases done.`
        : `Moved “${topic.name}” to ${PHASES.find((phase) => phase.n === Number(target))?.label || "the selected phase"}. Earlier phases were resolved; later phases were reset.`
    );
  };

  const addTopic = () => {
    const id = "t" + Date.now();
    setState((s) => ({
      ...s,
      topics: [
        { id, name: "New Topic", accounts: [], phases: emptyPhases(), phaseSchema: 2, animationPhaseSchema: isAnimation ? 4 : undefined, source: "", claudeChat: "", startDate: "", completionDate: "", uploadedDate: "", completed: false, ytShortCreated: false, ytMetadataCreated: false, ytThumbnailCreated: false, scheduleTime: "", closed: false, uploaded: false, uploadDetails: { link: "", publishDate: "", notes: "" }, notes: "", updated: Date.now() },
        ...s.topics,
      ],
    }));
  };

  // Level 1 bulk creator: one topic per line, no AI/API required.
  const addBulkTopics = () => {
    const names = bulkTopicText
      .split(/\r?\n/)
      .map((name) => name.trim())
      .filter(Boolean);
    if (!names.length) {
      setBulkTopicMessage("Paste at least one topic name first.");
      return;
    }

    const seen = new Set(state.topics.map((topic) => (topic.name || "").trim().toLocaleLowerCase()));
    const uniqueNames = [];
    let duplicates = 0;
    names.forEach((name) => {
      const key = name.toLocaleLowerCase();
      if (seen.has(key)) duplicates += 1;
      else {
        seen.add(key);
        uniqueNames.push(name);
      }
    });

    if (!uniqueNames.length) {
      setBulkTopicMessage(`No new topics added. ${duplicates} duplicate${duplicates === 1 ? " was" : "s were"} skipped.`);
      return;
    }

    const now = Date.now();
    const newTopics = uniqueNames.map((name, index) => ({
      id: `t${now}_${index}`,
      name,
      accounts: [],
      phases: emptyPhases(),
      phaseSchema: 2,
      animationPhaseSchema: isAnimation ? 4 : undefined,
      source: "",
      claudeChat: "",
      startDate: "",
      completionDate: "",
      uploadedDate: "",
      completed: false,
      ytShortCreated: false,
      ytMetadataCreated: false,
      ytThumbnailCreated: false,
      scheduleTime: "",
      closed: false,
      uploaded: false,
      uploadDetails: { link: "", publishDate: "", notes: "" },
      notes: "",
      updated: now + index,
    }));

    setState((current) => ({ ...current, topics: [...newTopics, ...current.topics] }));
    setBulkTopicMessage(`${newTopics.length} topic${newTopics.length === 1 ? "" : "s"} added${duplicates ? ` · ${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped` : ""}.`);
    setBulkTopicText("");
  };

  const toggleTopicSelection = (id) => setSelectedTopicIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const selectVisibleTopics = () => setSelectedTopicIds((current) => {
    const visibleIds = visibleTopics.map((topic) => topic.id);
    return visibleIds.every((id) => current.includes(id)) ? current.filter((id) => !visibleIds.includes(id)) : [...new Set([...current, ...visibleIds])];
  });
  const applyBulkUpdates = () => {
    const ids = new Set(selectedTopicIds);
    if (!ids.size) { setBulkApplyMessage("Select at least one topic first."); return; }
    if (!bulkPhase && !bulkTargetDate && !bulkUploadStatus) { setBulkApplyMessage("Choose at least one update to apply."); return; }
    const now = Date.now();
    setState((current) => ({
      ...current,
      topics: current.topics.map((topic) => {
        if (!ids.has(topic.id)) return topic;
        const patch = { updated: now };
        if (bulkPhase) {
          const nextPhases = { ...(topic.phases || {}) };
          if (bulkPhase === "done") PHASES.forEach((phase) => { nextPhases[phase.n] = "done"; });
          else PHASES.forEach((phase) => { nextPhases[phase.n] = phase.n < Number(bulkPhase) ? "done" : phase.n === Number(bulkPhase) ? "active" : "pending"; });
          patch.phases = nextPhases;
          if (isAnimation) patch.uploaded = bulkPhase === "done";
        }
        if (bulkTargetDate) patch.completionDate = bulkTargetDate;
        if (bulkUploadStatus) {
          patch.uploaded = bulkUploadStatus === "uploaded";
          if (isAnimation) {
            patch.phases = { ...(patch.phases || topic.phases || {}), 7: bulkUploadStatus === "uploaded" ? "done" : "pending" };
            if (bulkUploadStatus === "notUploaded") {
              const p = { ...patch.phases };
              if (Object.values(p).every((status, index) => index === 6 || status === "done" || status === "skipped")) p[6] = "active";
              patch.phases = p;
            }
          }
        }
        return { ...topic, ...patch };
      }),
    }));
    setBulkApplyMessage(`Applied updates to ${ids.size} selected topic${ids.size === 1 ? "" : "s"}.`);
    setSelectedTopicIds([]);
    setBulkPhase(""); setBulkTargetDate(""); setBulkUploadStatus("");
  };

  const removeTopic = (id) => setState((s) => ({ ...s, topics: s.topics.filter((t) => t.id !== id) }));
  const toggleClosed = (id) => updateTopic(id, { closed: !state.topics.find((t) => t.id === id)?.closed });

  const updateAccount = (id, patch) => setState((s) => ({ ...s, accounts: s.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));

  const addAccount = () =>
    setState((s) => ({ ...s, accounts: [...s.accounts, { id: "a" + Date.now(), name: `Account ${s.accounts.length + 1}`, note: "" }] }));

  const removeAccount = (id) => {
    setState((s) => {
      if (s.accounts.length <= 1) return s;
      const remaining = s.accounts.filter((a) => a.id !== id);
      return {
        ...s,
        accounts: remaining,
        topics: s.topics.map((t) => ({ ...t, accounts: (t.accounts || []).filter((aid) => aid !== id), plannerAccountIds: (t.plannerAccountIds || []).filter((aid) => aid !== id) })),
      };
    });
    if (filterAccount === id) setFilterAccount("all");
  };



  const exportJSON = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${cfg.backupPrefix}-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const fileInputRef = useRef(null);
  const triggerImport = () => fileInputRef.current?.click();
  const importJSON = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed.accounts || !parsed.topics) throw new Error("bad shape");
        parsed.topics = migrateTopics(parsed.topics, isAnimation, isAnimation);
        setState(parsed);
      } catch {
        alert("That file doesn't look like a valid backup — restore cancelled.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  if (!loaded || !state) {
    return (
      <div style={{ background: "#14212B", color: "#E9E1CC", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "Georgia, serif" }}>
        Unrolling the ledger…
      </div>
    );
  }

  const currentPhaseOf = (topic) => {
    for (const p of PHASES) {
      const status = topic.phases?.[p.n] || "pending";
      if (status !== "done" && status !== "skipped") return p;
    }
    return null;
  };
  const topicDropdownOptions = state.topics.filter((t) =>
    (filterAccount === "all" || (t.accounts || []).includes(filterAccount)) &&
    (filterCompleted === "all" || (filterCompleted === "notCompleted" ? !t.completed : t.completed)) &&
    (filterUploaded === "all" || (filterUploaded === "notUploaded" ? !t.uploaded : t.uploaded))
  );
  const effectiveFilterTopic = topicDropdownOptions.some((t) => t.id === filterTopic) ? filterTopic : "all";
  const filteredTopics = state.topics.filter((t) => {
    const matchesBase = (filterAccount === "all" || (t.accounts || []).includes(filterAccount)) &&
      (effectiveFilterTopic === "all" || t.id === effectiveFilterTopic) &&
      (filterCompleted === "all" || (filterCompleted === "notCompleted" ? !t.completed : t.completed)) &&
      (filterUploaded === "all" || (filterUploaded === "notUploaded" ? !t.uploaded : t.uploaded));
    const accountSearch = (t.accounts || []).map((id) => state.accounts.find((a) => a.id === id)?.name || "").join(" ");
    const searchable = `${collectSearchableText(t)} ${accountSearch}`.toLocaleLowerCase();
    const query = boardSearch.trim().toLocaleLowerCase();
    const matchesSearch = !query || searchable.includes(query);
    const today = new Date(); const todayKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
    const uploadedNow = !!t.uploaded;
    const completedNow = !!t.completed || !!t.closed || uploadedNow;
    const readyNow = isAnimation && !completedNow && ANIMATION_PHASES.every((phase) => t.phases?.[phase.n] === "done");
    const overdueNow = !!t.completionDate && t.completionDate < todayKey && !uploadedNow;
    const priority = overdueNow ? "high" : readyNow || t.completionDate === todayKey ? "medium" : "normal";
    const current = currentPhaseOf(t);
    const phaseMatches = filterPhase === "all" || (filterPhase === "done" ? current === null : current?.n === Number(filterPhase));
    const started = PHASES.some((phase) => ["done", "skipped"].includes(t.phases?.[phase.n] || "pending"));
    const statusMatches = topicStatusFilter === "all" ||
      (topicStatusFilter === "uploaded" && uploadedNow) ||
      (topicStatusFilter === "completed" && completedNow) ||
      (topicStatusFilter === "ready" && readyNow) ||
      (topicStatusFilter === "notStarted" && !started && !completedNow) ||
      (topicStatusFilter === "inProgress" && started && !completedNow && !readyNow && current !== null);
    return matchesBase && matchesSearch && phaseMatches && statusMatches && (boardPriority === "all" || priority === boardPriority);
  });
  const visibleTopics = [...filteredTopics].sort((a, b) => {
    if (topicSort === "alphabetical") return (a.name || "").localeCompare(b.name || "");
    if (topicSort === "oldest") return (a.updated || 0) - (b.updated || 0);
    if (topicSort === "dueDate") return (a.completionDate || "9999-99-99").localeCompare(b.completionDate || "9999-99-99");
    if (topicSort === "phase") return (currentPhaseOf(a)?.n ?? 99) - (currentPhaseOf(b)?.n ?? 99);
    return (b.updated || 0) - (a.updated || 0);
  });
  const currentViewConfig = () => ({ boardSearch, boardPriority, topicStatusFilter, filterPhase, topicSort, filterAccount, filterCompleted, filterUploaded, filterTopic: effectiveFilterTopic });
  const saveCurrentTopicView = () => {
    const name = window.prompt("Name this saved view (e.g. Pending Animation):");
    if (!name?.trim()) return;
    const view = { id: `view_${Date.now()}`, name: name.trim(), config: currentViewConfig() };
    setSavedTopicViews((views) => [...views.filter((item) => item.name.toLowerCase() !== view.name.toLowerCase()), view]);
    setSelectedSavedView(view.id);
  };
  const applySavedTopicView = (id) => {
    setSelectedSavedView(id);
    const c = savedTopicViews.find((item) => item.id === id)?.config;
    if (!c) return;
    setBoardSearch(c.boardSearch || ""); setBoardPriority(c.boardPriority || "all");
    setTopicStatusFilter(c.topicStatusFilter || "all"); setFilterPhase(c.filterPhase || "all");
    setTopicSort(c.topicSort || "recent"); setFilterAccount(c.filterAccount || "all");
    setFilterCompleted(c.filterCompleted || "all"); setFilterUploaded(c.filterUploaded || "all"); setFilterTopic(c.filterTopic || "all");
  };
  const clearTopicFilters = () => {
    setBoardSearch(""); setBoardPriority("all"); setTopicStatusFilter("all"); setFilterPhase("all");
    setTopicSort("recent"); setFilterAccount("all"); setFilterCompleted("all"); setFilterUploaded("all"); setFilterTopic("all"); setSelectedSavedView("");
  };
  const accountCounts = state.accounts.reduce((acc, a) => {
    acc[a.id] = state.topics.filter((t) => (t.accounts || []).includes(a.id)).length;
    return acc;
  }, {});

  // ---- Summary stats ----
  // The tracker only covers topics that are NOT marked "Topic Completed".
  const openTopics = state.topics.filter((t) => !t.completed);
  const phaseCounts = {};
  PHASES.forEach((p) => (phaseCounts[p.n] = 0));
  let allPhasesDone = 0;
  openTopics.forEach((t) => {
    const cp = currentPhaseOf(t);
    if (cp) phaseCounts[cp.n]++;
    else allPhasesDone++;
  });
  let resolvedDots = 0;
  let totalDots = 0;
  openTopics.forEach((t) => {
    PHASES.forEach((p) => {
      const status = t.phases[p.n] || "pending";
      totalDots++;
      if (status === "done" || status === "skipped") resolvedDots++;
    });
  });
  const overallPct = totalDots ? Math.round((resolvedDots / totalDots) * 100) : 0;
  const totalTopics = openTopics.length;

  const doneCountOf = (t) => PHASES.filter((p) => t.phases[p.n] === "done").length;
  const isFullyComplete = (t) => currentPhaseOf(t) === null;
  const accountName = (id) => state.accounts.find((a) => a.id === id)?.name || "—";
  const accountNames = (ids) => (ids && ids.length ? ids.map(accountName).join(", ") : "—");

  // Click-through details for the tracker
  const toggleDetail = (d) =>
    setTrackerDetail((cur) => (cur && cur.type === d.type && cur.n === d.n ? null : d));
  const detailTopics = !trackerDetail
    ? []
    : openTopics.filter((t) => {
        const currentPhaseNumber = currentPhaseOf(t)?.n ?? null;
        if (trackerDetail.type === "phase") return currentPhaseNumber === Number(trackerDetail.n);
        if (trackerDetail.type === "done") return currentPhaseNumber === null;
        if (trackerDetail.type === "progress") return currentPhaseNumber !== null;
        return true;
      });
  const detailTitle = !trackerDetail
    ? ""
    : trackerDetail.type === "phase"
    ? `Open topics now at: ${trackerDetail.n}. ${PHASES.find((p) => p.n === trackerDetail.n)?.label}`
    : trackerDetail.type === "done"
    ? "Open topics with every phase done"
    : trackerDetail.type === "progress"
    ? "Open topics still in progress"
    : "All open topics (not marked completed)";
  const chip = (label, on) => (
    <span key={label} style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, border: `1px solid ${on ? "#4C9A5B" : "#33475A"}`, color: on ? "#4C9A5B" : "#6B7D8C" }}>{label}</span>
  );
  const openTopicCard = (id) => setActiveTopicDrawerId(id);

  return (
    <div style={{ minHeight: "100vh", background: "radial-gradient(1200px 600px at 10% -10%, #1a2c3a 0%, #14212B 55%), #14212B", color: "#E9E1CC", fontFamily: "'Inter', sans-serif", padding: `24px 16px 60px ${phasesSidebarOpen ? 220 : 60}px` }}>
      <style>{`
        * { box-sizing: border-box; }
        input, textarea, select { font-family:'Inter',sans-serif; background:#14212B; border:1px solid #33475A; color:#E9E1CC; border-radius:4px; padding:6px 8px; font-size:13px; outline:none; }
        input:focus, textarea:focus, select:focus { border-color:#C9A54B; }
        textarea { resize:vertical; min-height:40px; }
        button { font-family:'Inter',sans-serif; cursor:pointer; }
        ::placeholder { color:#6B7D8C; }
      `}</style>

      <div style={{ maxWidth: 1180, margin: "0 auto" }}>
        <div style={{ borderBottom: "1px solid #33475A", paddingBottom: 18, marginBottom: 22, display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <div>
            <div style={{ fontSize: 11, letterSpacing: "2.5px", color: "#5C8A80", marginBottom: 6 }}>{cfg.eyebrow}</div>
            <h1 style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 30, fontWeight: 600, margin: 0 }}>{cfg.heading}</h1>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 11, color: "#8FA5B3" }}>{syncFlash}</div>
            <div style={{ fontSize: 11, color: saveState === "synced" ? "#4C9A5B" : "#6B7D8C", minWidth: 60, textAlign: "right" }}>{saveState}</div>
            <button onClick={exportJSON} style={{ background: "transparent", border: "1px solid #3D5468", color: "#4F63EA", borderRadius: 4, padding: "6px 10px", fontSize: 12 }}>Export JSON</button>
            <button onClick={triggerImport} style={{ background: "transparent", border: "1px solid #3D5468", color: "#8FA5B3", borderRadius: 4, padding: "6px 10px", fontSize: 12 }}>Restore</button>
            <button onClick={() => signOut(auth)} style={{ background: "transparent", border: "1px solid #3D5468", color: "#8FA5B3", borderRadius: 4, padding: "6px 10px", fontSize: 12 }}>Sign out</button>
            <input ref={fileInputRef} type="file" accept="application/json" onChange={importJSON} style={{ display: "none" }} />
          </div>
        </div>

        {isAnimation && (
          <details className="workspace-collapsible">
            <summary><span>＋</span> Bulk Topic Creator <small>Paste and add multiple topics</small></summary>
          <section className="bulk-topic-creator" aria-label="Bulk Topic Creator">
            <div className="bulk-topic-heading">
              <div>
                <div className="bulk-topic-eyebrow">SAVE TIME · CREATE MULTIPLE ENTRIES</div>
                <h2>Bulk Topic Creator</h2>
                <p>Paste your topic names below, one topic per line. Existing and repeated names are skipped automatically.</p>
              </div>
              <span className="bulk-topic-count">Animation Content</span>
            </div>
            <textarea
              className="bulk-topic-input"
              value={bulkTopicText}
              onChange={(e) => { setBulkTopicText(e.target.value); setBulkTopicMessage(""); }}
              placeholder={"How Does an Automatic Washing Machine Work?\nHow Does a Refrigerator Work?\nHow Does GPS Work?"}
              rows={5}
              aria-label="Enter topic names, one per line"
            />
            <div className="bulk-topic-actions">
              <span className="bulk-topic-hint">{bulkTopicText.split(/\r?\n/).filter((line) => line.trim()).length} topic names detected</span>
              <div className="bulk-topic-action-buttons">
                <button type="button" className="bulk-topic-clear" onClick={() => { setBulkTopicText(""); setBulkTopicMessage(""); }}>Clear</button>
                <button type="button" className="bulk-topic-add" onClick={addBulkTopics}>＋ Add All Topics</button>
              </div>
            </div>
            {bulkTopicMessage && <div className="bulk-topic-message" role="status">{bulkTopicMessage}</div>}
          </section>
          </details>
        )}

        <details className="workspace-collapsible">
          <summary><span>◉</span> Production Overview & Phase Summary <small>Progress totals and open topics by phase</small></summary>
        <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: 20, alignItems: "center", background: "#1D2E3B", border: "1px solid #2C4053", borderRadius: 8, padding: 16, marginBottom: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div
              style={{
                width: 84,
                height: 84,
                borderRadius: "50%",
                background: `conic-gradient(#4C9A5B ${overallPct * 3.6}deg, #2C4053 0deg)`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <div style={{ width: 62, height: 62, borderRadius: "50%", background: "#1D2E3B", display: "flex", alignItems: "center", justifyContent: "center", flexDirection: "column" }}>
                <div style={{ fontSize: 18, fontWeight: 600 }}>{overallPct}%</div>
                <div style={{ fontSize: 8, color: "#8FA5B3" }}>complete</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {[
                { type: "all", value: totalTopics, label: "open topics", color: "#E9E1CC" },
                ...(!isAnimation ? [{ type: "done", value: allPhasesDone, label: "all phases done", color: "#4C9A5B" }] : []),
                { type: "progress", value: isAnimation ? totalTopics : totalTopics - allPhasesDone, label: "still in progress", color: "#D9A73B" },
              ].map((st) => {
                const active = trackerDetail && trackerDetail.type === st.type;
                return (
                  <button
                    key={st.type}
                    className="stat-btn"
                    onClick={() => toggleDetail({ type: st.type })}
                    title="Click to see these topics"
                    style={{ background: active ? "rgba(201,165,75,0.12)" : "transparent", border: `1px solid ${active ? "rgba(201,165,75,0.6)" : "transparent"}`, borderRadius: 8, padding: "6px 10px", textAlign: "left", cursor: "pointer", color: "inherit" }}
                  >
                    <div style={{ fontSize: 22, fontWeight: 600, color: st.color }}>{st.value}</div>
                    <div style={{ fontSize: 10, color: "#8FA5B3" }}>{st.label}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ fontSize: 10, color: "#6B7D8C", marginBottom: 8, letterSpacing: 1 }}>
              OPEN TOPICS BY CURRENT PHASE <span style={{ color: "#5A6E7C", letterSpacing: 0 }}>— click a row for details</span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {PHASES.map((p) => {
                const count = phaseCounts[p.n];
                const pct = totalTopics ? (count / totalTopics) * 100 : 0;
                const active = trackerDetail && trackerDetail.type === "phase" && trackerDetail.n === p.n;
                return (
                  <button
                    key={p.n}
                    className="phase-row"
                    onClick={() => toggleDetail({ type: "phase", n: p.n })}
                    style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: active ? "rgba(201,165,75,0.12)" : "transparent", border: "none", borderRadius: 6, padding: "3px 6px", cursor: "pointer", textAlign: "left", color: "inherit" }}
                  >
                    <div style={{ width: 150, fontSize: 11, color: "#B9C3CB", flexShrink: 0 }}>{p.n}. {p.label}</div>
                    <div style={{ flex: 1, height: 8, background: "#14212B", borderRadius: 4, overflow: "hidden" }}>
                      <div style={{ width: `${pct}%`, height: "100%", background: "#D9A73B" }} />
                    </div>
                    <div style={{ width: 18, fontSize: 11, color: "#8FA5B3", textAlign: "right" }}>{count}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ gridColumn: "1 / -1", marginTop: 10, padding: "9px 11px", background: "#14212B", border: "1px solid #2C4053", borderRadius: 7, fontSize: 11, color: "#8FA5B3" }}>
            <span style={{ color: "#C9A54B", fontWeight: 600 }}>SMART WORKFLOW:</span> Topics are automatically grouped under their first unfinished phase. Finish the current phase to unlock the next one.
          </div>
          {phaseValidationMessage && (
            <div role="status" style={{ gridColumn: "1 / -1", marginTop: 8, padding: "9px 11px", background: "rgba(201,165,75,0.10)", border: "1px solid rgba(201,165,75,0.45)", borderRadius: 7, fontSize: 11, color: "#E9C46A" }}>
              {phaseValidationMessage}
            </div>
          )}
          {trackerDetail && (
            <div style={{ gridColumn: "1 / -1", borderTop: "1px solid #2C4053", paddingTop: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#C9A54B" }}>
                  {detailTitle} <span style={{ color: "#6B7D8C", fontWeight: 400 }}>({detailTopics.length})</span>
                </div>
                <button onClick={() => setTrackerDetail(null)} style={{ background: "transparent", border: "none", color: "#8FA5B3", fontSize: 16, cursor: "pointer", lineHeight: 1 }} title="Close details">×</button>
              </div>
              {detailTopics.length === 0 && <div style={{ fontSize: 12, color: "#6B7D8C" }}>No topics here right now.</div>}
              <div className="tracker-detail-scroll" style={{ maxHeight: 300, overflowY: "auto", paddingRight: 6 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 10 }}>
                {detailTopics.slice(0, 12).map((t) => {
                  const cp = currentPhaseOf(t);
                  const done = doneCountOf(t);
                  return (
                    <div key={t.id} className="detail-card" style={{ background: "#14212B", border: "1px solid #2C4053", borderRadius: 8, padding: 12, minWidth: 0, overflowWrap: "anywhere" }}>
                      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 2 }}>{t.name}</div>
                      <div style={{ fontSize: 11, color: "#8FA5B3", marginBottom: 8 }}>{accountNames(t.accounts)}</div>
                      <div style={{ fontSize: 11, color: "#B9C3CB", marginBottom: 6 }}>
                        Now at: <span style={{ color: "#D9A73B" }}>{cp ? `${cp.n}. ${cp.label}` : "all phases done"}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
                        <div style={{ display: "flex", gap: 4 }}>
                          {PHASES.map((p) => {
                            const st = t.phases[p.n] || "pending";
                            return <span key={p.n} title={`${p.label} — ${st}`} style={{ width: 9, height: 9, borderRadius: "50%", background: phaseColor(st), border: `1px solid ${st === "pending" ? "#33475A" : phaseColor(st)}` }} />;
                          })}
                        </div>
                        <span style={{ fontSize: 10, color: "#6B7D8C" }}>{done}/{PHASES.length} done</span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginBottom: 8 }}>
                        {chip(t.uploaded ? "Uploaded" : "Not uploaded", !!t.uploaded)}
                        {chip("Short", !!t.ytShortCreated)}
                        {chip("Metadata", !!t.ytMetadataCreated)}
                        {chip("Thumbnail", !!t.ytThumbnailCreated)}
                      </div>
                      {t.notes && (
                        <div style={{ fontSize: 11, color: "#8FA5B3", marginBottom: 8, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{t.notes}</div>
                      )}
                      <button
                        onClick={() => openTopicCard(t.id)}
                        style={{ background: "transparent", border: "1px solid #3D5468", color: "#E9E1CC", borderRadius: 4, padding: "4px 10px", fontSize: 11, cursor: "pointer" }}
                      >
                        Open topic card →
                      </button>
                    </div>
                  );
                })}
              </div>
              {detailTopics.length > 12 && <div className="tracker-detail-more">Showing 12 of {detailTopics.length} topics. Use Topic Discovery below to search and open the full list.</div>}
              </div>
            </div>
          )}
        </div>
        </details>

        <div style={{ marginBottom: 24 }}>
          <button
            onClick={() => setAccountsOpen((o) => !o)}
            style={{ display: "flex", alignItems: "center", gap: 8, background: "transparent", border: "none", cursor: "pointer", padding: 0, marginBottom: accountsOpen ? 10 : 0 }}
          >
            <span style={{ fontSize: 11, letterSpacing: 1, color: "#5C8A80" }}>{accountsOpen ? "▾" : "▸"} ACCOUNTS</span>
            <span style={{ fontSize: 11, color: "#6B7D8C" }}>({state.accounts.length})</span>
          </button>
          {accountsOpen && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
          {state.accounts.map((a) => (
            <div key={a.id} className="account-profile-card" style={{ background: "var(--surface, #1D2E3B)", border: "1px solid var(--border, #2C4053)", borderRadius: 12, padding: 14, position: "relative" }}>
              {state.accounts.length > 1 && <button onClick={() => removeAccount(a.id)} title="Remove account" style={{ position: "absolute", top: 9, right: 10, background: "transparent", border: "none", color: "var(--muted, #8FA5B3)", fontSize: 17, cursor: "pointer" }}>×</button>}
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
                <img src={accountAvatar(a)} alt={`${a.name} profile`} loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} style={{ width: 58, height: 58, borderRadius: "50%", objectFit: "cover", background: "#DCE8E5", border: "2px solid var(--accent, #48DFBD)", flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <input value={a.name} onChange={(e) => updateAccount(a.id, { name: e.target.value })} aria-label="Account name" style={{ width: "calc(100% - 18px)", fontWeight: 700, marginBottom: 4, border: "none", padding: "2px 0", background: "transparent" }} />
                  <div style={{ fontSize: 11, color: "var(--muted, #8FA5B3)" }}>{accountCounts[a.id] || 0} topic{accountCounts[a.id] === 1 ? "" : "s"} assigned</div>
                </div>
              </div>
              <label style={{ display: "block", fontSize: 10, color: "var(--muted, #8FA5B3)", marginBottom: 5 }}>PROFILE IMAGE URL <span style={{ opacity: .7 }}>(optional)</span></label>
              <input value={a.avatarUrl || ""} onChange={(e) => updateAccount(a.id, { avatarUrl: e.target.value })} placeholder="Paste a public image URL or leave blank for avatar" style={{ width: "100%", marginBottom: 8 }} />
              <input value={a.note || ""} onChange={(e) => updateAccount(a.id, { note: e.target.value })} placeholder="rate-limit / quota note" style={{ width: "100%" }} />
            </div>
          ))}
          <button onClick={addAccount} style={{ background: "transparent", border: "1px dashed #3D5468", borderRadius: 6, color: "#8FA5B3", fontSize: 13, minHeight: 84, display: "flex", alignItems: "center", justifyContent: "center" }}>+ Add account</button>
        </div>
          )}
        </div>

        <details className="workspace-collapsible">
          <summary><span>⌕</span> Topic Discovery & Filters <small>Search, filter, sort and saved views</small></summary>
        <section className="topic-discovery-panel" aria-label="Topic discovery and filters">
          <div className="topic-discovery-search-row">
            <div className="topic-discovery-search-wrap"><span aria-hidden="true">⌕</span><input className="board-search-input topic-discovery-search" value={boardSearch} onChange={(e) => setBoardSearch(e.target.value)} placeholder="Search topic name, notes, SEO, source, channel…" aria-label="Search all topic details" />{boardSearch && <button type="button" className="topic-clear-search" onClick={() => setBoardSearch("")} aria-label="Clear search">×</button>}</div>
            <button type="button" className="topic-discovery-primary" onClick={addTopic}>＋ New Topic</button>
          </div>
          <div className="topic-filter-grid">
            <label><span>Channel account</span><select value={filterAccount} onChange={(e) => setFilterAccount(e.target.value)}><option value="all">All accounts</option>{state.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label><span>Workflow phase</span><select value={filterPhase} onChange={(e) => setFilterPhase(e.target.value)}><option value="all">All phases</option>{PHASES.map((phase) => <option key={phase.n} value={String(phase.n)}>{phase.n}. {phase.label}</option>)}{!isAnimation && <option value="done">All phases done</option>}</select></label>
            {isAnimation && <label><span>Priority</span><select value={boardPriority} onChange={(e) => setBoardPriority(e.target.value)}><option value="all">All priorities</option><option value="high">High · overdue</option><option value="medium">Medium · due / ready</option><option value="normal">Normal</option></select></label>}
            <label><span>Topic completion</span><select value={filterCompleted} onChange={(e) => setFilterCompleted(e.target.value)}><option value="all">All</option><option value="notCompleted">Not completed</option><option value="completed">Completed</option></select></label>
            <label><span>YouTube status</span><select value={filterUploaded} onChange={(e) => setFilterUploaded(e.target.value)}><option value="all">All</option><option value="notUploaded">Not uploaded</option><option value="uploaded">Uploaded</option></select></label>
            <label><span>Sort by</span><select value={topicSort} onChange={(e) => setTopicSort(e.target.value)}><option value="recent">Recently updated</option><option value="oldest">Oldest updated</option><option value="alphabetical">A–Z topic name</option><option value="dueDate">Target date</option><option value="phase">Workflow phase</option></select></label>
            <label><span>Exact topic</span><select value={effectiveFilterTopic} onChange={(e) => setFilterTopic(e.target.value)}><option value="all">All topics</option>{topicDropdownOptions.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          </div>
          <div className="topic-discovery-footer"><div className="topic-result-count"><strong>{visibleTopics.length}</strong> of {state.topics.length} topics shown{boardSearch ? <> · matching “{boardSearch}”</> : null}</div><div className="topic-discovery-actions"><select aria-label="Saved topic views" value={selectedSavedView} onChange={(e) => applySavedTopicView(e.target.value)}><option value="">Saved views…</option>{savedTopicViews.map((view) => <option key={view.id} value={view.id}>{view.name}</option>)}</select><button type="button" onClick={saveCurrentTopicView}>☆ Save view</button>{selectedSavedView && <button type="button" onClick={() => { setSavedTopicViews((views) => views.filter((view) => view.id !== selectedSavedView)); setSelectedSavedView(""); }}>Delete view</button>}<button type="button" onClick={clearTopicFilters}>↺ Clear filters</button></div></div>
        </section>
        </details>

        <div className="tracker-view-toolbar">
          <div>
            <div className="tracker-view-title">WORK BOARD</div>
            <div className="tracker-view-subtitle">{visibleTopics.length} matching topics · switch views to scan, compare or move topics.</div>
          </div>
          <div className="tracker-view-actions" style={{display:"flex",alignItems:"center",justifyContent:"flex-end",gap:9,flexWrap:"wrap"}}>
            {isAnimation && <label className="tracker-status-filter" style={{display:"flex",alignItems:"center",gap:7,fontSize:12,color:"var(--muted, #8FA5B3)"}}>
              <span>Topic status</span>
              <select aria-label="Filter topics by status" value={topicStatusFilter} onChange={(e)=>setTopicStatusFilter(e.target.value)} style={{minWidth:145}}>
                <option value="all">All statuses</option>
                <option value="ready">Ready</option>
                <option value="inProgress">In Progress</option>
                <option value="completed">Completed</option>
                <option value="notStarted">Not Started</option>
              </select>
            </label>}
            <div className="tracker-view-switch" role="group" aria-label="Tracker view">
              <button type="button" className={boardView === "board" ? "active" : ""} onClick={() => setBoardView("board")}>▦ Board</button>
              <button type="button" className={boardView === "list" ? "active" : ""} onClick={() => setBoardView("list")}>▤ Cards</button><button type="button" className={boardView === "table" ? "active" : ""} onClick={() => setBoardView("table")}>☷ Table</button>
            </div>
          </div>
        </div>

        {isAnimation && (
          <details className="workspace-collapsible">
            <summary><span>☷</span> Bulk Topic Manager <small>Batch update selected topics</small></summary>
          <section className="bulk-manager-panel" aria-label="Bulk Topic Manager">
            <div className="bulk-manager-heading">
              <div><span className="bulk-manager-eyebrow">ANIMATION WORKSPACE · BATCH ACTIONS</span><h2>Bulk Topic Manager</h2><p>Select topics from the board or list, then apply updates together.</p></div>
              <div className="bulk-manager-selection"><strong>{selectedTopicIds.length}</strong><span>selected</span></div>
            </div>
            <div className="bulk-manager-tools">
              <button type="button" className="bulk-manager-select" onClick={selectVisibleTopics}>{visibleTopics.length && visibleTopics.every((topic) => selectedTopicIds.includes(topic.id)) ? "Deselect visible" : "Select visible"}</button>
              <label><span>Move to phase</span><select value={bulkPhase} onChange={(e) => setBulkPhase(e.target.value)}><option value="">No change</option>{PHASES.map((phase) => <option key={phase.n} value={String(phase.n)}>{phase.n}. {phase.label}</option>)}{!isAnimation && <option value="done">All phases done</option>}</select></label>
              <label><span>Production target</span><input type="date" value={bulkTargetDate} onChange={(e) => setBulkTargetDate(e.target.value)} /></label>
              <label><span>Upload status</span><select value={bulkUploadStatus} onChange={(e) => setBulkUploadStatus(e.target.value)}><option value="">No change</option><option value="uploaded">Mark uploaded</option><option value="notUploaded">Mark not uploaded</option></select></label>
              <button type="button" className="bulk-manager-apply" onClick={applyBulkUpdates} disabled={!selectedTopicIds.length}>Apply to selected</button>
              <button type="button" className="bulk-manager-clear" onClick={() => { setSelectedTopicIds([]); setBulkApplyMessage(""); }}>Clear selection</button>
            </div>
            {bulkApplyMessage && <div className="bulk-manager-message" role="status">{bulkApplyMessage}</div>}
          </section>
          </details>
        )}

        <div style={{ display: "flex", gap: 16, alignItems: "center", fontSize: 11, color: "#8FA5B3", marginBottom: 18, flexWrap: "wrap" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: "50%", background: "#4C9A5B", display: "inline-block" }} /> done</span>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: "50%", background: "#D9A73B", display: "inline-block" }} /> in progress</span>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: "50%", border: "2px solid #33475A", display: "inline-block" }} /> not started</span>
          <span style={{ display: "flex", alignItems: "center", gap: 5 }}><span style={{ width: 10, height: 10, borderRadius: "50%", background: "#8C5A3C", display: "inline-block" }} /> skipped</span>
          <span style={{ color: "#5A6E7C" }}>{yesNo ? "— tap a dot to switch No / Yes" : "— tap a dot to cycle status"}</span>
        </div>

        {phasesSidebarOpen ? (
          <div
            style={{
              position: "fixed", top: 90, left: 16, width: 186, zIndex: 30,
              background: "#1D2E3B", border: "1px solid #2C4053", borderRadius: 8, padding: 14,
              maxHeight: "calc(100vh - 110px)", overflowY: "auto",
            }}
          >
            <button
              onClick={() => setPhasesSidebarOpen(false)}
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", background: "transparent", border: "none", cursor: "pointer", padding: 0, marginBottom: 8 }}
            >
              <span style={{ fontSize: 10, letterSpacing: 1, color: "#5C8A80" }}>PIPELINE PHASES</span>
              <span style={{ fontSize: 12, color: "#6B7D8C" }}>▾</span>
            </button>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 11, color: "#B9C3CB" }}>
              {PHASES.map((p) => (
                <div key={p.n} style={{ display: "flex", gap: 6 }}>
                  <span style={{ color: "#6B7D8C", flexShrink: 0 }}>{p.n}.</span>
                  <span>{p.label}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <button
            onClick={() => setPhasesSidebarOpen(true)}
            title="Show pipeline phases"
            style={{
              position: "fixed", top: 90, left: 16, zIndex: 30, width: 44,
              background: "#1D2E3B", border: "1px solid #2C4053", borderRadius: 8, padding: "10px 6px",
              color: "#5C8A80", fontSize: 10, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 6,
            }}
          >
            <span>▸</span>
            <span style={{ writingMode: "vertical-rl", letterSpacing: 1 }}>PHASES</span>
          </button>
        )}

        {boardView === "board" ? (
          <div id="topics-grid" className="jira-board" aria-label="Topic workflow Kanban board">
            {[...PHASES.map((phase) => ({ key: String(phase.n), title: phase.label, number: phase.n })), ...(!isAnimation ? [{ key: "done", title: "All phases done", number: null }] : [])].map((column) => {
              const columnTopics = visibleTopics.filter((topic) => {
                const current = currentPhaseOf(topic);
                return column.key === "done" ? current === null : current?.n === column.number;
              });
              const isOver = dragOverColumn === column.key;
              return (
                <section
                  key={column.key}
                  className={`jira-column${isOver ? " is-over" : ""}`}
                  onDragOver={(event) => { event.preventDefault(); setDragOverColumn(column.key); }}
                  onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragOverColumn(null); }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const id = event.dataTransfer.getData("text/topic-id") || draggedTopicId;
                    if (id) moveTopicToPhase(id, column.key);
                    setDraggedTopicId(null);
                    setDragOverColumn(null);
                  }}
                >
                  <div className="jira-column-head">
                    <div className="jira-column-heading">
                      <span className={`jira-column-dot ${column.key === "done" ? "done" : ""}`} />
                      <span>{column.number ? `${column.number}. ` : ""}{column.title}</span>
                    </div>
                    <span className="jira-column-count">{columnTopics.length}</span>
                  </div>
                  <div className="jira-column-body">
                    {columnTopics.length === 0 && <div className="jira-empty-drop">Drop topic here</div>}
                    {columnTopics.map((topic) => {
                      const doneSteps = PHASES.filter((phase) => ["done", "skipped"].includes(topic.phases?.[phase.n] || "pending")).length;
                      const current = currentPhaseOf(topic);
                      return (
                        <details
                          key={topic.id}
                          className={`jira-topic-card jira-topic-card-disclosure${draggedTopicId === topic.id ? " is-dragging" : ""}`}
                          draggable
                          onDragStart={(event) => {
                            setDraggedTopicId(topic.id);
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/topic-id", topic.id);
                          }}
                          onDragEnd={() => { setDraggedTopicId(null); setDragOverColumn(null); }}
                        >
                          <summary><strong>{topic.name || "Untitled topic"}</strong><span>{current ? `${current.n}. ${current.label}` : "Workflow complete"}</span></summary>
                          <div className="jira-topic-card-content">
                          <div className="jira-topic-card-top">
                            {isAnimation && <label className="bulk-topic-select"><input type="checkbox" checked={selectedTopicIds.includes(topic.id)} onChange={() => toggleTopicSelection(topic.id)} onClick={(event) => event.stopPropagation()} /><span>Select</span></label>}
                            <span className="jira-topic-key">{topic.id}</span>
                            <span className={`jira-topic-status${column.key === "done" ? " is-done" : ""}`}>{column.key === "done" ? "DONE" : "IN PROGRESS"}</span>
                          </div>
                          <div className="jira-topic-name">{topic.name}</div>
                          {isAnimation && (() => { const now = new Date(); const key = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`; const late = !!topic.completionDate && topic.completionDate < key && !topic.uploaded; const ready = !topic.uploaded && ANIMATION_PHASES.every((phase) => topic.phases?.[phase.n] === "done"); return <span className={`jira-priority-pill ${late ? "is-high" : ready || topic.completionDate === key ? "is-medium" : "is-normal"}`}>{late ? "HIGH · OVERDUE" : ready ? "READY TO PUBLISH" : topic.completionDate === key ? "DUE TODAY" : "NORMAL"}</span>; })()}
                          <div className="jira-topic-meta">{(topic.accounts || []).length ? (topic.accounts || []).map(accountName).join(", ") : "Unassigned"}</div>
                          <div className="jira-topic-progress">
                            <span>{doneSteps}/{PHASES.length} phases</span>
                            <span className="jira-progress-track"><span style={{ width: `${(doneSteps / PHASES.length) * 100}%` }} /></span>
                          </div>
                          <div className="jira-topic-card-actions">
                            <button type="button" onClick={() => openTopicCard(topic.id)}>Open details ↗</button>
                            {(!isAnimation || current) && <select
                              aria-label={`Move ${topic.name} to another phase`}
                              value={current ? String(current.n) : "done"}
                              onChange={(event) => moveTopicToPhase(topic.id, event.target.value)}
                            >
                              {PHASES.map((phase) => <option key={phase.n} value={String(phase.n)}>{phase.n}. {phase.label}</option>)}
                              {!isAnimation && <option value="done">All phases done</option>}
                            </select>}
                          </div>
                          </div>
                        </details>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {visibleTopics.length === 0 && <div className="jira-board-empty">No topics match the selected filters. Clear a filter or add a new topic.</div>}
            {isAnimation && visibleTopics.length > 0 && visibleTopics.every((topic) => currentPhaseOf(topic) === null) && <div className="jira-board-empty">All matching topics have completed these workflow phases. Switch to Table view to review them.</div>}
          </div>
        ) : boardView === "table" ? (
          <div className="topic-results-table-wrap"><table className="topic-results-table"><thead><tr><th>TOPIC</th><th>CHANNEL</th><th>CURRENT PHASE</th><th>PROGRESS</th><th>TARGET DATE</th><th>STATUS</th><th></th></tr></thead><tbody>
            {visibleTopics.map((topic) => { const current = currentPhaseOf(topic); const doneSteps = PHASES.filter((phase) => ["done","skipped"].includes(topic.phases?.[phase.n] || "pending")).length; const uploaded = !!topic.uploaded; const ready = isAnimation && !uploaded && ANIMATION_PHASES.every((phase) => topic.phases?.[phase.n] === "done"); return <tr key={topic.id}><td><div className="topic-table-name">{topic.name || "Untitled topic"}</div><small>{topic.id}</small></td><td>{(topic.accounts || []).length ? (topic.accounts || []).map(accountName).join(", ") : "Unassigned"}</td><td>{current ? `${current.n}. ${current.label}` : "All phases done"}</td><td><div className="topic-table-progress"><span>{doneSteps}/{PHASES.length}</span><i><b style={{width:`${doneSteps / PHASES.length * 100}%`}} /></i></div></td><td>{topic.completionDate || "—"}</td><td><span className={`topic-table-status ${uploaded ? "is-uploaded" : ready ? "is-ready" : current ? "is-active" : "is-done"}`}>{uploaded ? "UPLOADED" : ready ? "READY" : current ? "IN PROGRESS" : "DONE"}</span></td><td><button type="button" className="topic-table-open" onClick={() => openTopicCard(topic.id)}>Open ↗</button></td></tr>; })}
            {!visibleTopics.length && <tr><td colSpan="7" className="topic-table-empty">No topics match these filters. Try clearing one or more filters.</td></tr>}
          </tbody></table></div>
        ) : (
        <div id="topics-grid" className="topics-grid" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 14 }}>
          {visibleTopics.length === 0 && <div style={{ gridColumn: "1 / -1", color: "#6B7D8C", fontSize: 13, padding: "20px 0" }}>No topics for this account yet. Add one above.</div>}
          {visibleTopics.map((t) => (
            <details key={t.id} className="topic-tile-disclosure">
              <summary><strong>{t.name || "Untitled topic"}</strong><span>{currentPhaseOf(t) ? `${currentPhaseOf(t).n}. ${currentPhaseOf(t).label}` : "Workflow complete"}</span></summary>
            <div className="topic-tile" style={{ background: "#1D2E3B", border: "1px solid #2C4053", borderRadius: 8, padding: 16, opacity: t.closed ? 0.55 : 1, minWidth: 0, overflow: "hidden", overflowWrap: "anywhere" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                {isAnimation && <label className="bulk-topic-select"><input type="checkbox" checked={selectedTopicIds.includes(t.id)} onChange={() => toggleTopicSelection(t.id)} /><span>Select</span></label>}
                <input value={t.name} onChange={(e) => updateTopic(t.id, { name: e.target.value })} style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 17, fontWeight: 600, flex: "1 1 100px", minWidth: 0, border: "none", background: "transparent", padding: "2px 0" }} />
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button onClick={() => toggleClosed(t.id)} style={{ background: t.closed ? "#2C4053" : "transparent", border: "1px solid #3D5468", color: t.closed ? "#8FA5B3" : "#C9A54B", borderRadius: 4, padding: "5px 9px", fontSize: 12 }}>{t.closed ? "Reopen" : "Close"}</button>
                  <button onClick={() => removeTopic(t.id)} style={{ background: "transparent", border: "1px solid #DC2626", color: "#DC2626", borderRadius: 4, padding: "5px 9px", fontSize: 12 }}>Remove</button>
                </div>
              </div>

              <div className="topic-planner-account-summary" style={{ marginBottom: 12, padding: "8px 10px", borderRadius: 6, background: "var(--surface-2, #14212B)", border: "1px solid var(--border, #3D5468)" }}>
                <div style={{ fontSize: 10, color: "#6B7D8C", marginBottom: 5 }}>PLANNER ASSIGNED ACCOUNTS</div>
                <div style={{ fontSize: 12, color: "var(--text, #B9C3CB)" }}>{(t.accounts || []).length ? (t.accounts || []).map(accountName).join(" · ") : "No account assigned yet — assign it from 2D Animation Daily Planner."}</div>
              </div>

              {yesNo ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
                  {PHASES.map((p) => {
                    const yes = (t.phases[p.n] || "pending") === "done";
                    return (
                      <button
                        key={p.n}
                        onClick={() => togglePhase(t, p.n)}
                        title="Click to switch Yes / No"
                        style={{ display: "flex", alignItems: "center", gap: 8, background: "transparent", border: "none", padding: "2px 0", cursor: "pointer", textAlign: "left", color: "inherit" }}
                      >
                        <span style={{ width: 18, height: 18, borderRadius: "50%", flexShrink: 0, border: `2px solid ${yes ? "#4C9A5B" : "#33475A"}`, background: yes ? "#4C9A5B" : "transparent", color: "#FFFFFF", fontSize: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>{yes ? "✓" : ""}</span>
                        <span style={{ fontSize: 12, color: yes ? "#B9C3CB" : "#8FA5B3", flex: 1, minWidth: 0 }}>{p.n}. {p.label}</span>
                        <span style={{ fontSize: 10, color: yes ? "#4C9A5B" : "#6B7D8C" }}>{yes ? "Yes" : "No"}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
              <div style={{ display: "flex", alignItems: "center", marginBottom: 12, overflowX: "auto", paddingBottom: 4 }}>
                {PHASES.map((p, i) => {
                  const status = t.phases[p.n] || "pending";
                  return (
                    <React.Fragment key={p.n}>
                      <button
                        onClick={() => togglePhase(t, p.n)}
                        disabled={isAnimation && p.n === 2}
                        title={isAnimation && p.n === 2 ? "Managed by 2D Animation Daily Planner" : `${p.label} — ${yesNo ? (status === "done" ? "yes" : "no") : status}`}
                        style={{
                          width: 24, height: 24, borderRadius: "50%", flexShrink: 0,
                          border: `2px solid ${status === "pending" ? "#33475A" : phaseColor(status)}`,
                          background: status === "pending" ? "transparent" : phaseColor(status),
                          color: status === "done" || status === "skipped" ? "#FFFFFF" : "#E9E1CC",
                          fontSize: 11, fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center",
                          cursor: "pointer", opacity: status === "skipped" ? 0.75 : 1,
                        }}
                      >
                        {status === "skipped" ? "×" : p.n}
                      </button>
                      {i < PHASES.length - 1 && <div style={{ flex: 1, minWidth: 3, height: 2, background: "#2C4053" }} />}
                    </React.Fragment>
                  );
                })}
              </div>
              )}
              <div style={{ fontSize: 10, color: "#6B7D8C", marginTop: -5, marginBottom: 10 }}>
                Next available: {currentPhaseOf(t) ? `${currentPhaseOf(t).n}. ${currentPhaseOf(t).label}` : "All phases resolved"}
              </div>

              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                <div style={{ fontSize: 10, color: "#6B7D8C" }} title="Yes makes this topic selectable in the Upload Schedule page's add-topic picker">TOPIC COMPLETED</div>
                <div style={{ display: "flex", border: "1px solid #33475A", borderRadius: 999, overflow: "hidden" }}>
                  <button
                    onClick={() => updateTopic(t.id, { completed: false })}
                    style={{ fontSize: 11, padding: "5px 12px", border: "none", background: !t.completed ? "#2C4053" : "transparent", color: !t.completed ? "#E9E1CC" : "#6B7D8C" }}
                  >
                    No
                  </button>
                  <button
                    onClick={() => updateTopic(t.id, { completed: true })}
                    style={{ fontSize: 11, padding: "5px 12px", border: "none", background: t.completed ? "#C9A54B" : "transparent", color: t.completed ? "#FFFFFF" : "#6B7D8C" }}
                  >
                    Yes
                  </button>
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
                <div style={{ fontSize: 10, color: "#6B7D8C" }}>{isAnimation ? "UPLOAD STATUS" : "YOUTUBE STATUS"}</div>
                <div style={{ display: "flex", border: "1px solid #33475A", borderRadius: 999, overflow: "hidden" }}>
                  <button
                    onClick={() => updateTopic(t.id, isAnimation ? { uploaded: false, phases: { ...t.phases, 7: "pending" } } : { uploaded: false })}
                    style={{ fontSize: 11, padding: "5px 12px", border: "none", background: !t.uploaded ? "#2C4053" : "transparent", color: !t.uploaded ? "#E9E1CC" : "#6B7D8C" }}
                  >
                    Not Uploaded
                  </button>
                  <button
                    onClick={() => { updateTopic(t.id, isAnimation ? { uploaded: true, phases: { ...t.phases, 7: "done" } } : { uploaded: true }); setUploadModalTopicId(t.id); }}
                    style={{ fontSize: 11, padding: "5px 12px", border: "none", background: t.uploaded ? "#4C9A5B" : "transparent", color: t.uploaded ? "#FFFFFF" : "#6B7D8C" }}
                  >
                    Uploaded
                  </button>
                </div>
                {t.uploaded && (
                  <button onClick={() => setUploadModalTopicId(t.id)} style={{ fontSize: 11, background: "transparent", border: "1px solid #3D5468", color: "#8FA5B3", borderRadius: 4, padding: "5px 9px" }}>
                    View details
                  </button>
                )}
              </div>

              <textarea value={t.notes} onChange={(e) => updateTopic(t.id, { notes: e.target.value })} placeholder="Notes — blockers, decisions pending, rate limits hit…" style={{ width: "100%" }} />

              <div style={{ fontSize: 10, color: "#5A6E7C", marginTop: 8, textAlign: "right" }}>updated {timeAgo(t.updated)}</div>
            </div>
            </details>
          ))}
        </div>
        )}
      </div>

      {isAnimation && activeTopicDrawerId && (() => {
        const topic = state.topics.find((item) => item.id === activeTopicDrawerId);
        if (!topic) return null;
        const completedPhases = PHASES.filter((phase) => ["done", "skipped"].includes(topic.phases?.[phase.n] || "pending")).length;
        const current = currentPhaseOf(topic);
        const accounts = state.accounts || [];
        return (
          <div className="topic-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setActiveTopicDrawerId(null); }}>
            <aside className="topic-detail-drawer" role="dialog" aria-modal="true" aria-label={`Topic details: ${topic.name}`}>
              <header className="topic-drawer-header">
                <div><span className="topic-drawer-eyebrow">ANIMATION WORKSPACE / TOPIC DETAILS</span><div className="topic-drawer-key">{topic.id}</div></div>
                <button type="button" className="topic-drawer-close" onClick={() => setActiveTopicDrawerId(null)} aria-label="Close topic details">×</button>
              </header>
              <div className="topic-drawer-body">
                <div className="topic-drawer-title-row">
                  <input className="topic-drawer-title-input" value={topic.name || ""} onChange={(event) => updateTopic(topic.id, { name: event.target.value })} aria-label="Topic title" />
                  <span className={`topic-drawer-status ${topic.uploaded ? "is-uploaded" : topic.closed ? "is-closed" : ""}`}>{topic.uploaded ? "UPLOADED" : topic.closed ? "CLOSED" : "IN PROGRESS"}</span>
                </div>
                <div className="topic-drawer-progress-card">
                  <div className="topic-drawer-progress-heading"><strong>Production progress</strong><span>{completedPhases}/{PHASES.length} phases</span></div>
                  <div className="topic-drawer-progress-track"><span style={{ width: `${(completedPhases / PHASES.length) * 100}%` }} /></div>
                  <small>{current ? `Current phase: ${current.n}. ${current.label}` : "All production phases completed"}</small>
                </div>
                <section className="topic-drawer-section">
                  <div className="topic-drawer-section-title">PRODUCTION WORKFLOW</div>
                  <div className="topic-drawer-phases">
                    {PHASES.map((phase) => {
                      const status = topic.phases?.[phase.n] || "pending";
                      return <button key={phase.n} type="button" className={`topic-drawer-phase phase-${status}`} onClick={() => togglePhase(topic, phase.n)} title="Click to update phase status">
                        <span className="topic-drawer-phase-number">{status === "done" ? "✓" : status === "skipped" ? "–" : phase.n}</span>
                        <span className="topic-drawer-phase-label">{phase.label}</span>
                        <span className="topic-drawer-phase-state">{status}</span>
                      </button>;
                    })}
                  </div>
                  {phaseValidationMessage && <div className="topic-drawer-hint">{phaseValidationMessage}</div>}
                </section>
                <section className="topic-drawer-section">
                  <div className="topic-drawer-section-title">SCHEDULE</div>
                  <div className="topic-drawer-field-grid">
                    <label>Start date<input type="date" value={topic.startDate || ""} onChange={(event) => updateTopic(topic.id, { startDate: event.target.value })}/></label>
                    <label>Target date<input type="date" value={topic.completionDate || ""} onChange={(event) => updateTopic(topic.id, { completionDate: event.target.value })}/></label>
                  </div>
                </section>
                <section className="topic-drawer-section">
                  <div className="topic-drawer-section-title">PLANNER ASSIGNED ACCOUNTS</div>
                  <div className="topic-drawer-muted">{(topic.accounts || []).length ? (topic.accounts || []).map((id) => accounts.find((account) => account.id === id)?.name || "Removed account").join(" · ") : "No account assigned yet. Use 2D Animation Daily Planner to assign this topic."}</div>
                </section>
                <section className="topic-drawer-section topic-drawer-seo-section">
                  <div className="topic-drawer-section-title">YOUTUBE SHORTS SEO</div>
                  {[
                    ["youtubeDescription", "YouTube Description", "Write the YouTube Shorts description…", 5],
                    ["youtubeHashtags", "YouTube Hashtags", "#Shorts #Science #Telugu…", 3],
                    ["youtubeTags", "YouTube Tags", "Add comma-separated YouTube tags…", 3],
                    ["seoKeywords", "SEO Keywords", "Add searchable keywords, separated by commas…", 3],
                    ["pinnedComment", "Pinned Comment", "Write the comment to pin under the Short…", 3],
                  ].map(([key, label, placeholder, rows]) => (
                    <label className="topic-drawer-seo-field" key={key}>
                      <span>{label}</span>
                      <textarea className="topic-drawer-notes" value={topic.seo?.[key] || ""} onChange={(event) => updateTopic(topic.id, { seo: { ...(topic.seo || {}), [key]: event.target.value } })} placeholder={placeholder} rows={rows}/>
                    </label>
                  ))}
                </section>
                <section className="topic-drawer-section topic-drawer-seo-section">
                  <div className="topic-drawer-section-title">INSTAGRAM REELS SEO</div>
                  <label className="topic-drawer-seo-field">
                    <span>Caption</span>
                    <textarea className="topic-drawer-notes" value={topic.seo?.instagramCaption || ""} onChange={(event) => updateTopic(topic.id, { seo: { ...(topic.seo || {}), instagramCaption: event.target.value } })} placeholder="Write the Instagram Reels caption…" rows={5}/>
                  </label>
                </section>
                <section className="topic-drawer-section">
                  <div className="topic-drawer-section-title">NOTES</div>
                  <textarea className="topic-drawer-notes" value={topic.notes || ""} onChange={(event) => updateTopic(topic.id, { notes: event.target.value })} placeholder="Add production notes…" rows={4}/>
                </section>
                <section className="topic-drawer-section topic-drawer-flags">
                  <label><input type="checkbox" checked={!!topic.completed} onChange={(event) => updateTopic(topic.id, { completed: event.target.checked })}/> Topic completed</label>
                  <label><input type="checkbox" checked={!!topic.uploaded} onChange={(event) => updateTopic(topic.id, { uploaded: event.target.checked, phases: { ...(topic.phases || {}), 7: event.target.checked ? "done" : "pending" } })}/> Mark as uploaded</label>
                </section>
              </div>
              <footer className="topic-drawer-footer">
                <button type="button" className="topic-drawer-danger" onClick={() => { if (window.confirm(`Remove “${topic.name}”?`)) { removeTopic(topic.id); setActiveTopicDrawerId(null); } }}>Remove topic</button>
                <button type="button" className="topic-drawer-secondary" onClick={() => { toggleClosed(topic.id); }}> {topic.closed ? "Reopen topic" : "Close topic"}</button>
                <button type="button" className="topic-drawer-primary" onClick={() => setActiveTopicDrawerId(null)}>Done</button>
              </footer>
            </aside>
          </div>
        );
      })()}

      {uploadModalTopicId && (() => {
        const modalTopic = state.topics.find((tt) => tt.id === uploadModalTopicId);
        if (!modalTopic) return null;
        const details = modalTopic.uploadDetails || { link: "", publishDate: "", notes: "" };
        return (
          <div
            onClick={() => setUploadModalTopicId(null)}
            style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 60, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
          >
            <div onClick={(e) => e.stopPropagation()} style={{ background: "#1D2E3B", border: "1px solid #2C4053", borderRadius: 10, padding: 22, width: "100%", maxWidth: 440 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
                <div style={{ fontSize: 11, letterSpacing: 1.5, color: "#5C8A80" }}>YOUTUBE UPLOAD DETAILS</div>
                <button onClick={() => setUploadModalTopicId(null)} style={{ background: "transparent", border: "none", color: "#8FA5B3", fontSize: 16, cursor: "pointer" }}>×</button>
              </div>
              <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 18, fontWeight: 600, marginBottom: 16 }}>{modalTopic.name}</div>

              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 10, color: "#6B7D8C", marginBottom: 3 }}>YOUTUBE LINK</div>
                <input
                  value={details.link}
                  onChange={(e) => updateTopic(modalTopic.id, { uploadDetails: { ...details, link: e.target.value } })}
                  placeholder="https://youtube.com/watch?v=…"
                  style={{ width: "100%" }}
                />
              </div>
              <div style={{ marginBottom: 12 }}>
                <div style={{ fontSize: 10, color: "#6B7D8C", marginBottom: 3 }}>PUBLISH DATE</div>
                <input
                  type="date"
                  value={details.publishDate}
                  onChange={(e) => updateTopic(modalTopic.id, { uploadDetails: { ...details, publishDate: e.target.value }, uploadedDate: e.target.value })}
                  style={{ width: "100%" }}
                />
              </div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 10, color: "#6B7D8C", marginBottom: 3 }}>NOTES</div>
                <textarea
                  value={details.notes}
                  onChange={(e) => updateTopic(modalTopic.id, { uploadDetails: { ...details, notes: e.target.value } })}
                  placeholder="Performance notes, thumbnail version, anything worth remembering…"
                  style={{ width: "100%", minHeight: 70 }}
                />
              </div>
              <button
                onClick={() => setUploadModalTopicId(null)}
                style={{ width: "100%", background: "#C9A54B", color: "#FFFFFF", border: "none", borderRadius: 4, padding: 10, fontWeight: 600, fontSize: 13 }}
              >
                Done
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

function CountdownTimer() {
  const [inputD, setInputD] = useState(0);
  const [inputH, setInputH] = useState(0);
  const [inputM, setInputM] = useState(25);
  const [inputS, setInputS] = useState(0);
  const [remaining, setRemaining] = useState(null); // seconds left, or null if not started
  const [running, setRunning] = useState(false);
  const intervalRef = useRef(null);

  useEffect(() => {
    if (running) {
      intervalRef.current = setInterval(() => {
        setRemaining((r) => {
          if (r <= 1) {
            clearInterval(intervalRef.current);
            setRunning(false);
            return 0;
          }
          return r - 1;
        });
      }, 1000);
    }
    return () => clearInterval(intervalRef.current);
  }, [running]);

  const totalSet = inputD * 86400 + inputH * 3600 + inputM * 60 + inputS;

  const start = () => {
    if (remaining === null || remaining === 0) setRemaining(totalSet);
    if (totalSet > 0 || remaining > 0) setRunning(true);
  };
  const pause = () => setRunning(false);
  const reset = () => {
    setRunning(false);
    setRemaining(null);
  };

  const display = remaining === null ? totalSet : remaining;
  const dd = Math.floor(display / 86400);
  const hh = Math.floor((display % 86400) / 3600);
  const mm = Math.floor((display % 3600) / 60);
  const ss = display % 60;
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <div style={{ background: "#1D2E3B", border: "1px solid #2C4053", borderRadius: 10, padding: 20, maxWidth: 380, margin: "0 auto 28px", textAlign: "center" }}>
      <div style={{ fontSize: 11, letterSpacing: 1.5, color: "#5C8A80", marginBottom: 10 }}>TIMER</div>
      <div style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 32, fontWeight: 600, marginBottom: 14, color: remaining === 0 ? "#D9A73B" : "#E9E1CC" }}>
        {dd}d {pad(hh)}:{pad(mm)}:{pad(ss)}
      </div>
      {remaining === null && (
        <div style={{ display: "flex", gap: 6, justifyContent: "center", marginBottom: 14, flexWrap: "wrap" }}>
          <div>
            <input type="number" min="0" value={inputD} onChange={(e) => setInputD(Math.max(0, parseInt(e.target.value, 10) || 0))} style={{ width: 50, textAlign: "center" }} title="Days" />
            <div style={{ fontSize: 9, color: "#6B7D8C", marginTop: 2 }}>days</div>
          </div>
          <div>
            <input type="number" min="0" value={inputH} onChange={(e) => setInputH(Math.max(0, parseInt(e.target.value, 10) || 0))} style={{ width: 50, textAlign: "center" }} title="Hours" />
            <div style={{ fontSize: 9, color: "#6B7D8C", marginTop: 2 }}>hrs</div>
          </div>
          <div>
            <input type="number" min="0" max="59" value={inputM} onChange={(e) => setInputM(Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0)))} style={{ width: 50, textAlign: "center" }} title="Minutes" />
            <div style={{ fontSize: 9, color: "#6B7D8C", marginTop: 2 }}>min</div>
          </div>
          <div>
            <input type="number" min="0" max="59" value={inputS} onChange={(e) => setInputS(Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0)))} style={{ width: 50, textAlign: "center" }} title="Seconds" />
            <div style={{ fontSize: 9, color: "#6B7D8C", marginTop: 2 }}>sec</div>
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
        {!running ? (
          <button onClick={start} style={{ background: "#C9A54B", color: "#14212B", border: "none", borderRadius: 4, padding: "8px 16px", fontWeight: 600, fontSize: 13 }}>
            {remaining && remaining > 0 ? "Resume" : "Start"}
          </button>
        ) : (
          <button onClick={pause} style={{ background: "transparent", border: "1px solid #3D5468", color: "#E9E1CC", borderRadius: 4, padding: "8px 16px", fontSize: 13 }}>
            Pause
          </button>
        )}
        <button onClick={reset} style={{ background: "transparent", border: "1px solid #3D5468", color: "#8FA5B3", borderRadius: 4, padding: "8px 16px", fontSize: 13 }}>
          Reset
        </button>
      </div>
    </div>
  );
}

function AnimationCommandCenter({ user, onOpenTopic, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const ref = doc(db, "users", user.uid, "animationTracker", "main");
    const unsubscribe = onSnapshot(ref, (snap) => {
      if (snap.exists()) {
        const saved = snap.data();
        setData({ ...saved, topics: migrateTopics(saved.topics, true, true) });
      } else {
        setData({ accounts: [], topics: [] });
      }
      setLoading(false);
      setError("");
    }, () => {
      setError("Could not load animation workspace. Check your connection and permissions.");
      setLoading(false);
    });
    return unsubscribe;
  }, [user.uid]);

  const topics = data?.topics || [];
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
  const weekAgo = new Date(today); weekAgo.setDate(weekAgo.getDate() - 6);
  const weekKey = `${weekAgo.getFullYear()}-${String(weekAgo.getMonth()+1).padStart(2,"0")}-${String(weekAgo.getDate()).padStart(2,"0")}`;
  const phaseFor = (topic) => ANIMATION_PHASES.find((phase) => (topic.phases?.[phase.n] || "pending") !== "done") || ANIMATION_PHASES[1];
  const isUploaded = (topic) => !!topic.uploaded;
  const active = topics.filter((topic) => !isUploaded(topic));
  const uploaded = topics.filter(isUploaded);
  const ready = topics.filter((topic) => !isUploaded(topic) && ANIMATION_PHASES.every((phase) => topic.phases?.[phase.n] === "done"));
  const overdue = topics.filter((topic) => !isUploaded(topic) && topic.completionDate && topic.completionDate < todayKey);
  const dueToday = topics.filter((topic) => !isUploaded(topic) && topic.completionDate === todayKey);
  const publishedThisWeek = uploaded.filter((topic) => {
    const date = topic.uploadedDate || topic.uploadDetails?.publishDate || "";
    return date >= weekKey && date <= todayKey;
  });
  const phaseCounts = ANIMATION_PHASES.map((phase) => ({ ...phase, count: active.filter((topic) => phaseFor(topic).n === phase.n).length }));
  const attentionTopics = [...overdue, ...dueToday.filter((topic) => !overdue.some((item) => item.id === topic.id)), ...ready.filter((topic) => !overdue.some((item) => item.id === topic.id) && !dueToday.some((item) => item.id === topic.id))].slice(0, 6);
  const open = (topic) => onOpenTopic(topic.id);
  const accounts = data?.accounts || [];
  const accountStats = accounts.map((account) => ({ ...account, topicCount: topics.filter((topic) => (topic.accounts || []).includes(account.id)).length }));
  const weeklyUploads = Array.from({ length: 7 }, (_, index) => {
    const day = new Date(today); day.setDate(today.getDate() - (6 - index));
    const key = `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,"0")}-${String(day.getDate()).padStart(2,"0")}`;
    return { label: day.toLocaleDateString([], { weekday: "short" }), count: uploaded.filter((topic) => (topic.uploadedDate || topic.uploadDetails?.publishDate || "") === key).length };
  });
  const maxWeeklyUploads = Math.max(1, ...weeklyUploads.map((day) => day.count));
  const completionRate = topics.length ? Math.round(topics.reduce((sum, topic) => sum + ANIMATION_PHASES.filter((phase) => ["done", "skipped"].includes(topic.phases?.[phase.n])).length, 0) / (topics.length * ANIMATION_PHASES.length) * 100) : 0;
  const greeting = today.getHours() < 12 ? "Good morning" : today.getHours() < 18 ? "Good afternoon" : "Good evening";

  if (loading) return <div className="animation-command"><div className="command-loading">Loading animation workspace…</div></div>;

  return (
    <div className="animation-command adminator-dashboard">
      <div className="adminator-welcome-row">
        <div>
          <div className="command-eyebrow">VIGNANIKAHUB / CREATOR ANALYTICS</div>
          <h1>{greeting}, creator <span>✦</span></h1>
          <p>Here’s what’s happening across your animation content today.</p>
        </div>
        <div className="adminator-date-card"><span className="adminator-date-icon">▦</span><div><small>TODAY</small><strong>{today.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}</strong></div></div>
      </div>
      {error && <div className="command-error">{error}</div>}
      <div className="adminator-kpi-grid">
        <article className="adminator-kpi-card"><div className="adminator-kpi-top"><span className="adminator-kpi-icon is-blue">▤</span><span className="adminator-kpi-caption">ALL CONTENT</span></div><strong>{topics.length}</strong><small>Total topics in your workspace</small><div className="adminator-kpi-foot"><span className="adminator-kpi-dot is-blue"/> Content library</div></article>
        <article className="adminator-kpi-card"><div className="adminator-kpi-top"><span className="adminator-kpi-icon is-orange">◷</span><span className="adminator-kpi-caption">IN PRODUCTION</span></div><strong>{active.length}</strong><small>Topics still moving through workflow</small><div className="adminator-kpi-foot"><span className="adminator-kpi-dot is-orange"/> Active pipeline</div></article>
        <article className="adminator-kpi-card"><div className="adminator-kpi-top"><span className="adminator-kpi-icon is-green">✓</span><span className="adminator-kpi-caption">READY TO PUBLISH</span></div><strong>{ready.length}</strong><small>Production and both SEO steps complete</small><div className="adminator-kpi-foot"><span className="adminator-kpi-dot is-green"/> Awaiting upload</div></article>
        <article className="adminator-kpi-card"><div className="adminator-kpi-top"><span className="adminator-kpi-icon is-purple">↗</span><span className="adminator-kpi-caption">PUBLISHED · 7 DAYS</span></div><strong>{publishedThisWeek.length}</strong><small>Uploads recorded in the last 7 days</small><div className="adminator-kpi-foot"><span className="adminator-kpi-dot is-purple"/> Publishing activity</div></article>
      </div>

      <div className="adminator-dashboard-grid adminator-primary-grid">
        <section className="adminator-card adminator-chart-card">
          <div className="adminator-card-heading"><div><h2>Publishing overview</h2><p>Daily uploads over the last 7 days</p></div><button className="adminator-text-action" onClick={() => onNavigate("animationSchedule")}>View schedule ↗</button></div>
          <div className="adminator-chart-summary"><div><strong>{publishedThisWeek.length}</strong><span>Published this week</span></div><div className="adminator-chart-legend"><i/> Uploaded Shorts</div></div>
          <div className="adminator-bar-chart" role="img" aria-label="Daily uploads over the last seven days">{weeklyUploads.map((day, index) => <div className="adminator-bar-column" key={`${day.label}-${index}`}><div className="adminator-bar-track"><i style={{ height: `${Math.max(day.count ? 12 : 4, day.count / maxWeeklyUploads * 100)}%` }} /></div><span>{day.label}</span><b>{day.count}</b></div>)}</div>
        </section>
        <section className="adminator-card adminator-progress-card">
          <div className="adminator-card-heading"><div><h2>Production health</h2><p>Overall workflow completion</p></div><button className="adminator-icon-action" onClick={() => onNavigate("animation")} aria-label="Open production board">↗</button></div>
          <div className="adminator-donut-wrap"><div className="adminator-donut" style={{ "--progress": `${completionRate}%` }}><div><strong>{completionRate}%</strong><span>completed</span></div></div></div>
          <div className="adminator-progress-legend"><div><i className="is-green"/><span>Completed steps</span><b>{topics.reduce((sum, topic) => sum + ANIMATION_PHASES.filter((phase) => topic.phases?.[phase.n] === "done").length, 0)}</b></div><div><i className="is-muted"/><span>Remaining steps</span><b>{topics.reduce((sum, topic) => sum + ANIMATION_PHASES.filter((phase) => !["done", "skipped"].includes(topic.phases?.[phase.n])).length, 0)}</b></div></div>
        </section>
      </div>

      <div className="adminator-dashboard-grid adminator-secondary-grid">
        <section className="adminator-card adminator-priority-card">
          <div className="adminator-card-heading"><div><h2>Priority queue</h2><p>Next topics that need your attention</p></div><span className="adminator-pill-count">{attentionTopics.length} items</span></div>
          {attentionTopics.length ? <div className="adminator-table-wrap"><table className="adminator-table"><thead><tr><th>TOPIC</th><th>NEXT STEP</th><th>STATUS</th><th/></tr></thead><tbody>{attentionTopics.map((topic) => {
            const late = !!topic.completionDate && topic.completionDate < todayKey && !isUploaded(topic);
            const due = topic.completionDate === todayKey && !isUploaded(topic);
            const status = late ? "Overdue" : due ? "Due today" : "Ready";
            return <tr key={topic.id} onClick={() => open(topic)}><td><strong>{topic.name || "Untitled topic"}</strong><small>{topic.completionDate ? `Target ${topic.completionDate}` : "No target date"}</small></td><td>{phaseFor(topic).label}</td><td><span className={`adminator-status ${late ? "is-danger" : due ? "is-warning" : "is-success"}`}>{status}</span></td><td className="adminator-table-arrow">›</td></tr>;
          })}</tbody></table></div> : <div className="adminator-empty"><strong>All clear!</strong><span>Due and publish-ready topics will appear here.</span></div>}
          <button className="adminator-card-footer-action" onClick={() => onNavigate("animation")}>Open production board <span>→</span></button>
        </section>
        <section className="adminator-card adminator-pipeline-card">
          <div className="adminator-card-heading"><div><h2>Workflow pipeline</h2><p>Topics waiting at each stage</p></div><button className="adminator-text-action" onClick={() => onNavigate("animation")}>Manage ↗</button></div>
          <div className="adminator-pipeline-list">{phaseCounts.map((phase) => <button className="adminator-pipeline-row" key={phase.n} onClick={() => onNavigate("animation")}><span className="adminator-pipeline-index">{String(phase.n).padStart(2,"0")}</span><span className="adminator-pipeline-label">{phase.label}</span><span className="adminator-pipeline-track"><i style={{ width: `${active.length ? phase.count / active.length * 100 : 0}%` }}/></span><b>{phase.count}</b></button>)}</div>
        </section>
      </div>

      <div className="adminator-dashboard-grid adminator-tertiary-grid">
        <section className="adminator-card"><div className="adminator-card-heading"><div><h2>Channel accounts</h2><p>Topic distribution by account</p></div><button className="adminator-text-action" onClick={() => onNavigate("animation")}>Manage topics ↗</button></div>
          {accountStats.length ? <div className="adminator-account-list">{accountStats.slice(0,5).map((account) => <div className="adminator-account-row" key={account.id}><img src={account.avatarUrl?.trim() || `https://api.dicebear.com/11.x/notionists/svg?seed=${encodeURIComponent(account.id || account.name || "channel")}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`} alt=""/><span><strong>{account.name}</strong><small>{account.note || "Creator account"}</small></span><b>{account.topicCount}</b></div>)}</div> : <div className="adminator-empty"><strong>No accounts yet</strong><span>Add accounts in the production board.</span></div>}
        </section>
        <section className="adminator-card"><div className="adminator-card-heading"><div><h2>Publishing snapshot</h2><p>Quick status summary</p></div><span className="adminator-pill-count">Live</span></div>
          <div className="adminator-publish-grid"><div><strong>{dueToday.length}</strong><span>Due today</span></div><div><strong>{overdue.length}</strong><span>Overdue</span></div><div><strong>{uploaded.length}</strong><span>Total uploaded</span></div><div><strong>{active.filter((topic) => !topic.completionDate).length}</strong><span>Unscheduled</span></div></div>
          <button className="adminator-card-footer-action" onClick={() => onNavigate("animationSchedule")}>Open upload schedule <span>→</span></button>
        </section>
      </div>
    </div>
  );
}

function ActivityCenter({ user, onOpenTopic }) {
  const [topics, setTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  useEffect(() => {
    const ref = doc(db, "users", user.uid, "animationTracker", "main");
    return onSnapshot(ref, (snap) => { const saved = snap.exists() ? snap.data() : {topics:[]}; setTopics(migrateTopics(saved.topics || [], true, true)); setLoading(false); }, () => setLoading(false));
  }, [user.uid]);
  const rows = topics.map((topic) => ({...topic, activityTime: topic.updated || 0, status: topic.uploaded ? "uploaded" : topic.closed ? "closed" : "active"})).filter((topic) => filter === "all" || topic.status === filter).sort((a,b) => b.activityTime-a.activityTime);
  const format = (stamp) => stamp ? new Date(stamp).toLocaleString([], {month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}) : "Date unavailable";
  if (loading) return <div className="activity-page"><div className="command-loading">Loading activity…</div></div>;
  return <div className="activity-page"><div className="command-heading-row"><div><div className="command-eyebrow">VIGNANIKAHUB / WORKSPACE</div><h1>Activity Center</h1><p>A live, read-only view of recently updated animation topics.</p></div><div className="command-actions"><button className="command-primary" onClick={() => onOpenTopic(rows[0]?.id)} disabled={!rows.length}>Open latest topic ↗</button></div></div><div className="activity-summary"><div><strong>{topics.length}</strong><span>Total topics</span></div><div><strong>{topics.filter(t => (Date.now()-(t.updated||0)) < 86400000).length}</strong><span>Updated in 24 hours</span></div><div><strong>{topics.filter(t => t.uploaded).length}</strong><span>Uploaded</span></div></div><div className="activity-toolbar"><div><h2>Recent activity</h2><p>Sorted by latest topic update</p></div><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All activity</option><option value="active">In production</option><option value="uploaded">Uploaded</option><option value="closed">Closed</option></select></div><div className="activity-feed">{rows.length ? rows.map((topic) => { const phase = ANIMATION_PHASES.find(p => !["done","skipped"].includes(topic.phases?.[p.n] || "pending")); return <button className="activity-row" key={topic.id} onClick={() => onOpenTopic(topic.id)}><span className={`activity-marker ${topic.status}`} /><span className="activity-row-main"><strong>{topic.name || "Untitled topic"}</strong><small>{topic.status === "uploaded" ? "Marked as uploaded" : topic.status === "closed" ? "Topic closed" : `Production updated · ${phase?.label || "Workflow complete"}`}</small></span><time>{format(topic.activityTime)}</time><b>›</b></button>; }) : <div className="command-empty"><strong>No activity found</strong><span>Try another filter or update a topic in the board.</span></div>}</div><p className="activity-footnote">Activity is derived from each topic’s existing <code>updated</code> timestamp. No new event log or Firebase collection is created.</p></div>;
}

function AnimationProductionCalendar({ user, onOpenTopic }) {
  const [topics, setTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [draggedId, setDraggedId] = useState(null);
  const [view, setView] = useState("month");
  const today = new Date();
  const keyOf = (date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
  const todayKey = keyOf(today);
  const monthKey = `${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,"0")}`;

  useEffect(() => {
    const ref = doc(db, "users", user.uid, "animationTracker", "main");
    return onSnapshot(ref, (snap) => {
      const saved = snap.exists() ? snap.data() : { topics: [] };
      setTopics(migrateTopics(saved.topics || [], true, true));
      setLoading(false);
      setError("");
    }, () => { setError("Could not load the animation calendar. Check your connection and permissions."); setLoading(false); });
  }, [user.uid]);

  const moveDate = async (topicId, dateKey) => {
    if (!topicId || !dateKey) return;
    const topic = topics.find((item) => item.id === topicId);
    if (!topic || topic.completionDate === dateKey) return;
    setSaving(true); setError("");
    try {
      const ref = doc(db, "users", user.uid, "animationTracker", "main");
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists()) throw new Error("Animation workspace was not found.");
        const data = snap.data();
        const updatedTopics = (data.topics || []).map((item) => item.id === topicId ? { ...item, completionDate: dateKey, updated: Date.now() } : item);
        transaction.set(ref, { ...data, topics: updatedTopics });
      });
    } catch (e) { setError("Date could not be saved. Please try again."); }
    finally { setSaving(false); setDraggedId(null); }
  };

  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first); start.setDate(first.getDate() - first.getDay());
  const cells = Array.from({length:42}, (_,i) => { const d = new Date(start); d.setDate(start.getDate()+i); return d; });
  const todayMonthKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}`;
  const weekRowStart = monthKey === todayMonthKey ? Math.floor((today.getDate()-1+first.getDay())/7)*7 : 0;
  const activeTopics = topics.filter((topic) => !(topic.uploaded));
  const unscheduled = activeTopics.filter((topic) => !topic.completionDate && !topic.closed && !topic.completed && ANIMATION_PHASES.every((phase) => topic.phases?.[phase.n] === "done"));
  const scheduled = topics.filter((topic) => topic.completionDate && topic.completionDate.startsWith(monthKey));
  const phaseFor = (topic) => ANIMATION_PHASES.find((phase) => (topic.phases?.[phase.n] || "pending") !== "done") || ANIMATION_PHASES[1];
  const dayTopics = (date) => topics.filter((topic) => topic.completionDate === keyOf(date));
  const changeMonth = (delta) => setMonth(new Date(month.getFullYear(), month.getMonth()+delta, 1));
  const dropOnDate = (event, dateKey) => { event.preventDefault(); if (draggedId) moveDate(draggedId, dateKey); };

  if (loading) return <div className="animation-calendar"><div className="command-loading">Loading production calendar…</div></div>;
  return <div className="animation-calendar">
    <div className="command-heading-row">
      <div><div className="command-eyebrow">VIGNANIKAHUB / ANIMATION WORKSPACE</div><h1>Production Calendar</h1><p>Plan animation production deadlines without changing your existing publishing schedule.</p></div>
      <div className="command-actions"><button className="command-secondary" onClick={() => onOpenTopic(null)}>Open animation board ↗</button><button className="command-primary" onClick={() => {setMonth(new Date(today.getFullYear(),today.getMonth(),1));setView("month");}}>Today</button></div>
    </div>
    {error && <div className="command-error">{error}</div>}
    <div className="calendar-summary-row">
      <div className="command-metric"><span className="command-metric-label">SCHEDULED THIS MONTH</span><strong>{scheduled.length}</strong><small>Topics with a target date</small></div>
      <div className="command-metric"><span className="command-metric-label">UNSCHEDULED</span><strong>{unscheduled.length}</strong><small>Active topics without a target date</small></div>
      <div className="command-metric"><span className="command-metric-label">OVERDUE</span><strong>{activeTopics.filter(t=>t.completionDate && t.completionDate < todayKey).length}</strong><small>Past target date, not uploaded</small></div>
    </div>
    <div className="calendar-layout">
      <section className="command-panel calendar-main-panel">
        <div className="calendar-toolbar"><div className="calendar-month-control"><button onClick={()=>changeMonth(-1)} aria-label="Previous month">‹</button><h2>{month.toLocaleDateString(undefined,{month:"long",year:"numeric"})}</h2><button onClick={()=>changeMonth(1)} aria-label="Next month">›</button></div><div className="calendar-view-switch"><button className={view==="month"?"is-selected":""} onClick={()=>setView("month")}>Month</button><button className={view==="week"?"is-selected":""} onClick={()=>setView("week")}>Week</button></div></div>
        <div className="calendar-weekdays">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(day=><span key={day}>{day}</span>)}</div>
        <div className={`calendar-grid ${view==="week"?"is-week":""}`}>{(view==="week"?cells.slice(0,7):cells).map((date)=>{
          const dateKey=keyOf(date); const items=dayTopics(date); const inMonth=date.getMonth()===month.getMonth();
          return <div key={dateKey} className={`calendar-day ${inMonth?"":"is-outside"} ${dateKey===todayKey?"is-today":""}`} onDragOver={(e)=>e.preventDefault()} onDrop={(e)=>dropOnDate(e,dateKey)}>
            <div className="calendar-day-number">{date.getDate()}</div>
            <div className="calendar-day-topics">{items.slice(0,4).map(topic=><button key={topic.id} draggable onDragStart={()=>setDraggedId(topic.id)} onDragEnd={()=>setDraggedId(null)} onClick={()=>onOpenTopic(topic.id)} className={`calendar-topic-chip ${topic.uploaded?"is-uploaded":""}`} title={`${topic.name} · ${phaseFor(topic).label}`}><span>{topic.name||"Untitled"}</span><small>{topic.uploaded?"Uploaded":phaseFor(topic).label}</small></button>)}{items.length>4&&<span className="calendar-more">+{items.length-4} more</span>}</div>
          </div>;
        })}</div>
        <div className="calendar-legend"><span><i className="legend-active"/> In production</span><span><i className="legend-uploaded"/> Uploaded</span><span>Drag a topic to another date to reschedule its target date</span></div>
      </section>
      <aside className="command-panel calendar-unscheduled"><div className="command-panel-heading"><div><h2>Unscheduled topics</h2><p>Drag onto a calendar date to set a target</p></div><span className="command-count">{unscheduled.length}</span></div>
        {unscheduled.length? <div className="calendar-unscheduled-list">{unscheduled.map(topic=><div key={topic.id} className="calendar-unscheduled-item" draggable onDragStart={()=>setDraggedId(topic.id)} onDragEnd={()=>setDraggedId(null)}><button onClick={()=>onOpenTopic(topic.id)}><strong>{topic.name||"Untitled topic"}</strong><small>{phaseFor(topic).label}</small></button><span className="calendar-grip">⠿</span></div>)}</div>:<div className="command-empty"><strong>All active topics are scheduled</strong><span>New topics without target dates will appear here.</span></div>}
        <div className="calendar-side-note"><strong>Scheduling note</strong><span>Calendar dates update the existing <code>completionDate</code> target field. Actual upload dates and upload status are not changed.</span></div>
      </aside>
    </div>
    {saving&&<div className="calendar-saving">Saving date to Firebase…</div>}
  </div>;
}

function AnimationUploadCalendar({ user, onOpenTopic }) {
  const [topics, setTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [view, setView] = useState("month");
  const [draggedId, setDraggedId] = useState(null);
  const today = new Date();
  const keyOf = (date) => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
  const todayKey = keyOf(today);
  const monthKey = `${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,"0")}`;
  useEffect(() => {
    const ref = doc(db, "users", user.uid, "animationTracker", "main");
    return onSnapshot(ref, (snap) => {
      const saved = snap.exists() ? snap.data() : { topics: [] };
      const currentTopics = migrateTopics(saved.topics || [], true, true);
      setTopics(currentTopics);
      setLoading(false); setError("");

      // A date assigned on the 2D Animation Upload Schedule is the planned
      // publishing date. Once that date has passed, automatically record the
      // topic as uploaded using the scheduled date as its actual upload date.
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,"0")}-${String(today.getDate()).padStart(2,"0")}`;
      const hasPastScheduledTopics = currentTopics.some((topic) =>
        !topic.uploaded && !!topic.completionDate && /^\d{4}-\d{2}-\d{2}$/.test(topic.completionDate) && topic.completionDate < todayKey
      );
      if (hasPastScheduledTopics) {
        autoMarkPastScheduledAnimationTopics(ref).catch(() => {
          setError("Past scheduled topics could not be marked as uploaded automatically. Check your connection and permissions.");
        });
      }
    }, () => { setError("Could not load the upload calendar. Check your connection and permissions."); setLoading(false); });
  }, [user.uid]);
  const persistTopicPatch = async (topicId, patch) => {
    setSaving(true); setError("");
    try {
      const ref = doc(db, "users", user.uid, "animationTracker", "main");
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists()) throw new Error("Animation workspace was not found.");
        const data = snap.data();
        const updatedTopics = (data.topics || []).map((item) => item.id === topicId ? { ...item, ...patch, updated: Date.now() } : item);
        transaction.set(ref, { ...data, topics: updatedTopics });
      });
    } catch (e) { setError("Your change could not be saved. Please try again."); }
    finally { setSaving(false); setDraggedId(null); }
  };
  const dateFor = (topic) => topic.uploaded ? (topic.uploadedDate || topic.uploadDetails?.publishDate || "") : (topic.completionDate || "");
  const entries = topics.filter((topic) => dateFor(topic));
  const scheduled = entries.filter((topic) => !topic.uploaded && dateFor(topic).startsWith(monthKey));
  const published = entries.filter((topic) => topic.uploaded && dateFor(topic).startsWith(monthKey));
  const unscheduled = topics.filter((topic) => !topic.uploaded && !topic.completionDate && !topic.closed && !topic.completed && ANIMATION_PHASES.every((phase) => topic.phases?.[phase.n] === "done"));
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first); start.setDate(first.getDate() - first.getDay());
  const cells = Array.from({length:42}, (_,i) => { const d = new Date(start); d.setDate(start.getDate()+i); return d; });
  const changeMonth = (delta) => setMonth(new Date(month.getFullYear(), month.getMonth()+delta, 1));
  const dayTopics = (date) => entries.filter((topic) => dateFor(topic) === keyOf(date));
  const dropOnDate = (event, dateKey) => { event.preventDefault(); if (draggedId) { const topic = topics.find(t => t.id === draggedId); persistTopicPatch(draggedId, topic?.uploaded ? { uploadedDate: dateKey } : { completionDate: dateKey }); } };
  if (loading) return <div className="animation-calendar"><div className="command-loading">Loading upload calendar…</div></div>;
  return <div className="animation-calendar">
    <div className="command-heading-row"><div><div className="command-eyebrow">VIGNANIKAHUB / ANIMATION WORKSPACE</div><h1>2D Animation Upload Schedule</h1><p>Plan daily Shorts uploads, track published dates, and reschedule topics from one calendar</p></div><div className="command-actions"><button className="command-secondary" onClick={() => onOpenTopic(null)}>Open animation board ↗</button><button className="command-primary" onClick={() => {setMonth(new Date(today.getFullYear(),today.getMonth(),1));setView("month");}}>Today</button></div></div>
    {error && <div className="command-error">{error}</div>}
    <div className="calendar-summary-row">
      <div className="command-metric"><span className="command-metric-label">PLANNED THIS MONTH</span><strong>{scheduled.length}</strong><small>Shorts scheduled to upload</small></div>
      <div className="command-metric"><span className="command-metric-label">PUBLISHED THIS MONTH</span><strong>{published.length}</strong><small>Marked as uploaded</small></div>
      <div className="command-metric"><span className="command-metric-label">UNSCHEDULED</span><strong>{unscheduled.length}</strong><small>Topics without an upload date</small></div>
    </div>
    <div className="calendar-layout">
      <section className="command-panel calendar-main-panel">
        <div className="calendar-toolbar"><div className="calendar-month-control"><button onClick={()=>changeMonth(-1)} aria-label="Previous month">‹</button><h2>{month.toLocaleDateString(undefined,{month:"long",year:"numeric"})}</h2><button onClick={()=>changeMonth(1)} aria-label="Next month">›</button></div><div className="calendar-view-switch"><button className={view==="month"?"is-selected":""} onClick={()=>setView("month")}>Month</button><button className={view==="week"?"is-selected":""} onClick={()=>setView("week")}>Week</button></div></div>
        <div className="calendar-weekdays">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(day=><span key={day}>{day}</span>)}</div>
        <div className={`calendar-grid ${view==="week"?"is-week":""}`}>{(view==="week"?cells.slice(weekRowStart,weekRowStart+7):cells).map((date)=>{const dateKey=keyOf(date);const items=dayTopics(date);const inMonth=date.getMonth()===month.getMonth();return <div key={dateKey} className={`calendar-day ${inMonth?"":"is-outside"} ${dateKey===todayKey?"is-today":""}`} onDragOver={(e)=>e.preventDefault()} onDrop={(e)=>dropOnDate(e,dateKey)}><div className="calendar-day-number">{date.getDate()}</div><div className="calendar-day-topics">{items.slice(0,4).map(topic=><button key={topic.id} draggable onDragStart={()=>setDraggedId(topic.id)} onDragEnd={()=>setDraggedId(null)} onClick={()=>onOpenTopic(topic.id)} className={`calendar-topic-chip ${topic.uploaded?"is-uploaded":""}`} title={topic.name}><span>{topic.name||"Untitled topic"}</span><small>{topic.uploaded?"Published":"Planned Short"}</small></button>)}{items.length>4&&<span className="calendar-more">+{items.length-4} more</span>}</div></div>;})}</div>
        <div className="calendar-legend"><span><i className="legend-active"/> Planned upload</span><span><i className="legend-uploaded"/> Published</span><span>Drag a topic to another date to reschedule</span></div>
      </section>
      <aside className="command-panel calendar-unscheduled"><div className="command-panel-heading"><div><h2>Unscheduled topics</h2><p>Schedule a topic or mark it uploaded</p></div><span className="command-count">{unscheduled.length}</span></div>
        {unscheduled.length ? <div className="calendar-unscheduled-list">{unscheduled.map(topic=><div key={topic.id} className="calendar-unscheduled-item"><button onClick={()=>onOpenTopic(topic.id)}><strong>{topic.name||"Untitled topic"}</strong><small>Not scheduled</small></button><span className="calendar-grip" title="Drag from here" draggable onDragStart={()=>setDraggedId(topic.id)} onDragEnd={()=>setDraggedId(null)}>⠿</span></div>)}</div> : <div className="command-empty"><strong>All topics are scheduled</strong><span>New topics without upload dates will appear here.</span></div>}
        <div className="calendar-side-note"><strong>Upload tracking</strong><span>Calendar dates use the existing <code>completionDate</code> for planned uploads and <code>uploadedDate</code> for published Shorts. Firebase data structure stays unchanged.</span></div>
      </aside>
    </div>
    <section className="command-panel" style={{marginTop:14}}><div className="command-panel-heading"><div><h2>Upload activity</h2><p>Scheduled and published topics for {month.toLocaleDateString(undefined,{month:"long",year:"numeric"})}</p></div><span className="command-count">{scheduled.length+published.length}</span></div>{entries.filter(t=>dateFor(t).startsWith(monthKey)).sort((a,b)=>dateFor(a).localeCompare(dateFor(b))).length ? <div className="upload-calendar-list">{entries.filter(t=>dateFor(t).startsWith(monthKey)).sort((a,b)=>dateFor(a).localeCompare(dateFor(b))).map(topic=><div className="upload-calendar-row" key={topic.id}><span className={`upload-calendar-dot ${topic.uploaded?"is-uploaded":""}`}/><button className="upload-calendar-topic" onClick={()=>onOpenTopic(topic.id)}><strong>{topic.name||"Untitled topic"}</strong><small>{dateFor(topic)} · {topic.uploaded?"Published":"Planned"}</small></button><button className="upload-calendar-action" onClick={()=>persistTopicPatch(topic.id,topic.uploaded?{uploaded:false,completionDate:topic.uploadedDate||topic.completionDate||"",uploadedDate:""}:{uploaded:true,uploadedDate:topic.completionDate||keyOf(today)})}>{topic.uploaded?"Revert to planned":"Mark uploaded"}</button></div>)}</div> : <div className="command-empty"><strong>No uploads in this month</strong><span>Schedule topics by dragging them onto a date.</span></div>}</section>
    {saving&&<div className="calendar-saving">Saving upload schedule to Firebase…</div>}
  </div>;
}

function VideoEditPage({ user, onOpenTopic }) {
  const [topics, setTopics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState("");
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");
  const ref = doc(db, "users", user.uid, "animationTracker", "main");
  useEffect(() => onSnapshot(ref, snap => {
    const data = snap.exists() ? snap.data() : {};
    setTopics(migrateTopics(data.topics || [], true, true));
    setLoading(false);
  }, () => { setError("Could not load Video Edit tasks. Check Firebase connection and permissions."); setLoading(false); }), [user.uid]);
  const updateStatus = async (topic, status) => {
    setSavingId(topic.id); setError("");
    try {
      await runTransaction(db, async tx => {
        const snap = await tx.get(ref);
        const data = snap.exists() ? snap.data() : {};
        const nextTopics = (data.topics || []).map(t => t.id === topic.id ? { ...t, videoEditStatus: status, updated: Date.now() } : t);
        tx.set(ref, { ...data, topics: nextTopics });
      });
    } catch (e) { setError("Could not save Video Edit status. Please retry."); }
    finally { setSavingId(""); }
  };
  const rows = topics.filter(t => !t.closed && t.phases?.[1] === "done" && t.phases?.[2] === "done" && t.phases?.[3] === "done")
    .filter(t => filter === "all" || (t.videoEditStatus || "pending") === filter)
    .sort((a,b) => (a.name || "").localeCompare(b.name || ""));
  const counts = { pending: 0, active: 0, done: 0 };
  topics.filter(t => !t.closed && t.phases?.[1] === "done" && t.phases?.[2] === "done" && t.phases?.[3] === "done").forEach(t => { const st=t.videoEditStatus || "pending"; counts[st === "completed" ? "done" : st] = (counts[st === "completed" ? "done" : st] || 0) + 1; });
  if (loading) return <div className="animation-daily-planner"><div className="command-loading">Loading Video Edit tasks…</div></div>;
  return <div className="animation-daily-planner">
    <style>{`
      .animation-daily-planner { --planner-gap: 12px; }
      .animation-daily-planner .calendar-summary-row { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--planner-gap); margin:14px 0; }
      .animation-daily-planner .command-metric { min-width:0; padding:14px 16px; border-radius:10px; }
      .animation-daily-planner .daily-planner-layout { gap:14px !important; }
      .animation-daily-planner .command-panel { min-width:0; padding:16px; border-radius:12px; }
      .animation-daily-planner .daily-planner-calendar { margin:0; }
      .animation-daily-planner .calendar-toolbar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:12px; }
      .animation-daily-planner .daily-planner-add { display:grid; grid-template-columns:minmax(0,1fr); align-items:stretch; gap:14px; padding:14px; margin:0 0 14px; border-radius:10px; }
      .animation-daily-planner .daily-planner-topic-picker, .animation-daily-planner .daily-planner-account-picker { min-width:0; margin:0; }
      .animation-daily-planner .daily-planner-topic-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; margin-top:9px; max-height:190px; overflow-y:auto; padding:2px 4px 2px 2px; }
      .animation-daily-planner .daily-planner-topic-option { box-sizing:border-box; display:flex; align-items:flex-start; gap:9px; min-width:0; padding:9px 11px; border:1px solid var(--border, #334155); border-radius:8px; background:var(--panel-subtle, rgba(148,163,184,.04)); cursor:pointer; line-height:1.35; }
      .animation-daily-planner .daily-planner-topic-option.is-selected { border-color:var(--accent, #60a5fa); background:var(--surface-2, rgba(59,130,246,.12)); }
      .animation-daily-planner .daily-planner-topic-option input { flex:0 0 auto; margin:2px 0 0; }
      .animation-daily-planner .daily-planner-topic-option span { min-width:0; overflow-wrap:anywhere; }
      .animation-daily-planner .daily-planner-account-picker > div { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-top:9px; }
      .animation-daily-planner .daily-planner-account-option { box-sizing:border-box; display:flex; align-items:center; gap:8px; min-width:0; padding:9px 11px; border:1px solid var(--border, #334155); border-radius:8px; background:var(--panel-subtle, rgba(148,163,184,.04)); cursor:pointer; }
      .animation-daily-planner .daily-planner-account-option.is-selected { border-color:var(--accent, #60a5fa); background:var(--surface-2, rgba(59,130,246,.12)); }
      .animation-daily-planner .daily-planner-account-option.is-disabled { opacity:.48; cursor:not-allowed; }
      .animation-daily-planner .daily-planner-account-option span { min-width:0; overflow-wrap:anywhere; }
      .animation-daily-planner .daily-planner-add-action { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
      .animation-daily-planner .daily-planner-account-columns { display:flex !important; gap:12px !important; align-items:stretch !important; overflow-x:auto; overflow-y:hidden; padding:2px 2px 12px; scroll-snap-type:x proximity; }
      .animation-daily-planner .daily-planner-account-column { box-sizing:border-box; flex:0 0 248px; width:248px; min-width:248px !important; display:flex; flex-direction:column; gap:10px; padding:12px !important; border-radius:10px !important; scroll-snap-align:start; }
      .animation-daily-planner .daily-planner-account-column > div:first-child { min-height:32px; margin:0 0 2px !important; padding-bottom:9px; border-bottom:1px solid var(--border, #334155); }
      .animation-daily-planner .daily-planner-task { box-sizing:border-box; width:100%; min-width:0; display:flex; flex-direction:column; gap:10px; margin:0 !important; padding:11px !important; border-radius:9px; }
      .animation-daily-planner .daily-planner-task-top { display:flex; align-items:flex-start; gap:8px; min-width:0; }
      .animation-daily-planner .daily-planner-task-top > div { flex:1; min-width:0; }
      .animation-daily-planner .daily-planner-account-name small { display:block; margin:0 0 5px; line-height:1.3; }
      .animation-daily-planner .daily-planner-task-title { display:block; width:100%; min-width:0; text-align:left; line-height:1.4; overflow-wrap:anywhere; }
      .animation-daily-planner .daily-planner-task-controls { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:7px; align-items:center; }
      .animation-daily-planner .daily-planner-task-controls select, .animation-daily-planner .daily-planner-task-controls input { box-sizing:border-box; width:100%; min-width:0; max-width:100%; }
      .animation-daily-planner .daily-planner-task-controls .command-secondary { grid-column:1 / -1; width:100%; min-height:34px; }
      .animation-daily-planner .daily-planner-account-column .command-empty { box-sizing:border-box; width:100%; margin:0; padding:14px 10px !important; min-height:82px !important; display:flex; align-items:center; justify-content:center; text-align:center; border-radius:8px; }
      .animation-daily-planner .daily-planner-history { margin-top:14px; }
      .animation-daily-planner .daily-planner-history-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:8px; }
      @media (max-width:900px) { .animation-daily-planner .daily-planner-account-picker > div { grid-template-columns:repeat(2,minmax(0,1fr)); } }
      @media (max-width:640px) { .animation-daily-planner .calendar-summary-row { grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; } .animation-daily-planner .command-metric { padding:10px; } .animation-daily-planner .command-panel { padding:12px; } .animation-daily-planner .daily-planner-topic-list { grid-template-columns:1fr; max-height:180px; } .animation-daily-planner .daily-planner-account-picker > div { grid-template-columns:repeat(2,minmax(0,1fr)); } .animation-daily-planner .daily-planner-account-column { flex-basis: min(82vw, 280px); width:min(82vw,280px); min-width:min(82vw,280px) !important; } }
    `}</style>
    <div className="command-heading-row"><div><div className="command-eyebrow">VIGNANIKAHUB / ANIMATION WORKSPACE</div><h1>Video Edit</h1><p>Manage editing progress separately from the 2D Animation Content production board.</p></div><div className="command-actions"><button className="command-secondary" onClick={() => onOpenTopic(null)}>Open Animation Content ↗</button></div></div>
    {error && <div className="command-error">{error}</div>}
    <div className="calendar-summary-row"><div className="command-metric"><span className="command-metric-label">WAITING</span><strong>{counts.pending}</strong><small>Ready for editing</small></div><div className="command-metric"><span className="command-metric-label">IN PROGRESS</span><strong>{counts.active}</strong><small>Editing started</small></div><div className="command-metric"><span className="command-metric-label">COMPLETED</span><strong>{counts.done}</strong><small>Editing finished</small></div></div>
    <section className="command-panel" style={{marginTop:14}}><div className="command-panel-heading"><div><h2>Editing queue</h2><p>Topics appear here after script, speech and animation generation are complete.</p></div><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All statuses</option><option value="pending">Waiting</option><option value="active">In progress</option><option value="done">Completed</option></select></div>
      {rows.length ? <div className="upload-calendar-list">{rows.map(topic => <div className="upload-calendar-row" key={topic.id}><span className={`daily-task-status ${topic.videoEditStatus === "done" ? "is-completed" : topic.videoEditStatus === "active" ? "is-progress" : "is-pending"}`} /><button className="upload-calendar-topic" onClick={()=>onOpenTopic(topic.id)}><strong>{topic.name || "Untitled topic"}</strong><small>{(topic.accounts || []).length ? (topic.accounts || []).join(", ") : "No account assigned"} · Video editing</small></button><select aria-label={`Video edit status for ${topic.name}`} value={topic.videoEditStatus || "pending"} disabled={savingId===topic.id} onChange={e=>updateStatus(topic,e.target.value)}><option value="pending">Waiting</option><option value="active">In progress</option><option value="done">Completed</option></select></div>)}</div> : <div className="command-empty"><strong>No topics in this editing queue</strong><span>Complete the first three animation phases to see topics here.</span></div>}
    </section>
  </div>;
}

function syncPlannerTopicAccounts(topics, plans) {
  return (topics || []).map((topic) => {
    const previouslyManaged = topic.plannerAccountIds || [];
    const legacy = (topic.accounts || []).filter((id) => !previouslyManaged.includes(id));
    const planned = [...new Set(Object.values(plans || {}).flat().filter((task) => task.topicId === topic.id).map((task) => task.accountId))];
    return { ...topic, accounts: [...new Set([...legacy, ...planned])], plannerAccountIds: planned };
  });
}

// The Daily Planner is the source of truth for Animation Generated progress.
// If a topic has planner tasks, reflect their combined status in phase 2:
// Completed wins over In Progress, which wins over Not Started. Topics with
// no remaining planner tasks keep their existing phase value.
function syncPlannerTopicPhases(topics, plans) {
  const tasksByTopic = new Map();
  Object.values(plans || {}).flat().forEach((task) => {
    if (!task?.topicId) return;
    const statuses = tasksByTopic.get(task.topicId) || [];
    statuses.push(task.status || "not-started");
    tasksByTopic.set(task.topicId, statuses);
  });
  return (topics || []).map((topic) => {
    const statuses = tasksByTopic.get(topic.id);
    if (!statuses?.length) return topic;
    const phaseStatus = statuses.includes("completed")
      ? "done"
      : statuses.includes("in-progress")
        ? "active"
        : "pending";
    return {
      ...topic,
      phases: { ...(topic.phases || {}), 2: phaseStatus },
      animationPhaseSchema: 4,
      updated: Date.now(),
    };
  });
}

function AnimationDailyPlanner({ user, onOpenTopic }) {
  const [topics, setTopics] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [plans, setPlans] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [selectedDate, setSelectedDate] = useState(() => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; });
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(),new Date().getMonth(),1));
  const [topicId, setTopicId] = useState("");
  const [accountIds, setAccountIds] = useState([]);
  const [carryDates, setCarryDates] = useState({});
  const [statusFilter, setStatusFilter] = useState("all");
  const [expandedCompletedDates, setExpandedCompletedDates] = useState({});
  const [draggedTaskId, setDraggedTaskId] = useState(null);
  const [dragOverDate, setDragOverDate] = useState(null);
  const [dragOverTaskId, setDragOverTaskId] = useState(null);
  const keyOf = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  // Preselect the next calendar day so Carry forward is immediately available
  // for unfinished tasks without requiring an extra date-picker interaction.
  const defaultCarryDate = keyOf(new Date(new Date(`${selectedDate}T12:00:00`).getTime()+86400000));
  const carryDateForTask = (taskId) => carryDates[`${selectedDate}::${taskId}`] || defaultCarryDate;
  const todayKey = keyOf(new Date());
  const ref = doc(db,"users",user.uid,"animationTracker","main");
  useEffect(() => onSnapshot(ref,(snap)=>{
    const data=snap.exists()?snap.data():{};
    const rawTopics=data.topics||[];
    const currentPlans=data.dailyPlannerPlans||{};
    const syncedTopics=syncPlannerTopicAccounts(rawTopics,currentPlans);
    const phaseSyncedTopics=syncPlannerTopicPhases(syncedTopics,currentPlans);
    setTopics(migrateTopics(phaseSyncedTopics,true,true));
    setAccounts(data.accounts||[]);
    setPlans(currentPlans);
    setLoading(false); setError("");
    const needsSync=rawTopics.some((topic,index)=>JSON.stringify(topic.accounts||[])!==JSON.stringify(syncedTopics[index].accounts||[]) || JSON.stringify(topic.plannerAccountIds||[])!==JSON.stringify(syncedTopics[index].plannerAccountIds||[]));
    if(needsSync) runTransaction(db,async tx=>{
      const latest=await tx.get(ref);
      if(!latest.exists()) return;
      const latestData=latest.data();
      tx.set(ref,{...latestData,topics:syncPlannerTopicAccounts(latestData.topics||[],latestData.dailyPlannerPlans||{})});
    }).catch(()=>{});
  },()=>{setError("Could not load daily planner data. Check Firebase connection and permissions.");setLoading(false);}),[user.uid]);
  const dayTasks = plans[selectedDate] || [];
  const activeDayTasks = dayTasks.filter(task => task.status !== "completed");
  const completedDayTasks = dayTasks.filter(task => task.status === "completed");
  const completedSectionExpanded = !!expandedCompletedDates[selectedDate];
  const assignedTopicIds = new Set(dayTasks.map(t => t.topicId));
  const readyTopics = topics.filter(t => t.phases?.[1] === "done" && ["pending","active",undefined,null].includes(t.phases?.[2]) && !t.closed && !t.uploaded && !assignedTopicIds.has(t.id));
  const assignedAccountIds = new Set(dayTasks.map(t=>t.accountId));
  const availableAccounts = accounts.filter(a=>!assignedAccountIds.has(a.id));
  const completedCount = dayTasks.filter(t=>t.status==="completed").length;
  const inProgressCount = dayTasks.filter(t=>t.status==="in-progress").length;
  const savePlans = async (updater, successText) => {
    setSaving(true); setError(""); setMessage("");
    try {
      await runTransaction(db,async tx=>{
        const snap=await tx.get(ref);
        const data=snap.exists()?snap.data():{};
        const current=data.dailyPlannerPlans||{};
        const next=updater(current,data);
        // Daily Planner is the only place where a topic can be assigned to accounts.
        // Preserve legacy/manual account links, while syncing planner-managed links automatically.
        const topicsWithSyncedAccounts=syncPlannerTopicAccounts(data.topics||[],next);
        const topicsWithSyncedPhases=syncPlannerTopicPhases(topicsWithSyncedAccounts,next);
        tx.set(ref,{...data,topics:topicsWithSyncedPhases,dailyPlannerPlans:next});
      });
      setMessage(successText);
      return true;
    } catch(e) { setError(e?.message || "Could not save this plan. Please try again."); return false; }
    finally { setSaving(false); }
  };
  const addAssignments = async () => {
    if(!topicId || !accountIds.length){setError("Select a topic and at least one account.");return;}
    const chosen=topics.find(t=>t.id===topicId);
    if(!chosen || !(chosen.phases?.[1]==="done" && ["pending","active",undefined,null].includes(chosen.phases?.[2]))){setError("This topic is no longer waiting for animation generation.");return;}
    const saved = await savePlans(current=>{
      const existing=current[selectedDate]||[];
      const taken=new Set(existing.map(t=>t.accountId));
      const conflict=accountIds.find(id=>taken.has(id));
      if(conflict) throw new Error(`${accounts.find(a=>a.id===conflict)?.name||"This account"} already has a topic planned for ${selectedDate}.`);
      return {...current,[selectedDate]:[...existing,...accountIds.map(accountId=>({id:`${Date.now()}-${accountId}-${Math.random().toString(36).slice(2,7)}`,topicId,accountId,status:"not-started",createdAt:Date.now(),updatedAt:Date.now()}))]};
    },"Daily assignments added.");
    if(saved){setTopicId("");setAccountIds([]);}
  };
  const updateTask = (taskId,patch) => savePlans(
    current=>({...current,[selectedDate]:(current[selectedDate]||[]).map(t=>t.id===taskId?{...t,...patch,updatedAt:Date.now()}:t)}),
    patch.status === "completed"
      ? "Task completed. Animation Generated phase synced in Animation Content."
      : "Task updated. Animation Generated phase synced in Animation Content."
  );
  const removeTask = (taskId) => savePlans(current=>({...current,[selectedDate]:(current[selectedDate]||[]).filter(t=>t.id!==taskId)}),"Assignment removed.");
  // Drag a task onto another calendar day to move its assignment. The original
  // day is cleared only after the target-day account availability is validated.
  const moveTaskToDate = async (taskId, targetDate) => {
    const sourceDate = selectedDate;
    if (!taskId || !targetDate || targetDate === sourceDate) return;
    const task = (plans[sourceDate] || []).find(item => item.id === taskId);
    if (!task) { setError("This task is no longer on the selected date. Refresh the planner and try again."); return; }
    const targetTasks = plans[targetDate] || [];
    if (targetTasks.some(item => item.accountId === task.accountId)) {
      const accountName = accounts.find(a => a.id === task.accountId)?.name || "This account";
      setError(`${accountName} already has a task planned on ${targetDate}. Drop onto another date or carry it forward after freeing that account.`);
      return;
    }
    const saved = await savePlans(current => {
      const sourceTasks = current[sourceDate] || [];
      const movingTask = sourceTasks.find(item => item.id === taskId);
      if (!movingTask) throw new Error("This task is no longer present on the selected date.");
      const destinationTasks = current[targetDate] || [];
      if (destinationTasks.some(item => item.accountId === movingTask.accountId)) throw new Error("That account already has a task on the target date.");
      return {
        ...current,
        [sourceDate]: sourceTasks.filter(item => item.id !== taskId),
        [targetDate]: [...destinationTasks, { ...movingTask, updatedAt: Date.now(), movedFrom: sourceDate }],
      };
    }, `Task moved to ${targetDate}.`);
    if (saved) { setSelectedDate(targetDate); const d = new Date(`${targetDate}T12:00:00`); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)); }
  };
  // Dropping a task onto a different account column changes its account assignment.
  const moveTaskToAccount = async (taskId, targetAccountId) => {
    if (!taskId || !targetAccountId) return;
    const sourceTask = (plans[selectedDate] || []).find(item => item.id === taskId);
    if (!sourceTask || sourceTask.accountId === targetAccountId) return;
    const targetAccount = accounts.find(a => a.id === targetAccountId);
    if ((plans[selectedDate] || []).some(item => item.accountId === targetAccountId)) {
      setError(`${targetAccount?.name || "This account"} already has a topic planned for ${selectedDate}. Move or remove that assignment first.`);
      return;
    }
    await savePlans(current => {
      const list = current[selectedDate] || [];
      const moving = list.find(item => item.id === taskId);
      if (!moving) throw new Error("This task is no longer on the selected date. Refresh and try again.");
      if (list.some(item => item.accountId === targetAccountId)) throw new Error(`${targetAccount?.name || "This account"} already has a topic planned for this date.`);
      return { ...current, [selectedDate]: list.map(item => item.id === taskId ? { ...item, accountId: targetAccountId, updatedAt: Date.now(), movedFromAccountId: moving.accountId } : item) };
    }, `Task moved to ${targetAccount?.name || "the selected account"}.`);
  };
  // Drop one card onto another to reorder within an account; cross-account drops reassign it.
  const reorderDayTasks = async (sourceTaskId, targetTaskId) => {
    if (!sourceTaskId || !targetTaskId || sourceTaskId === targetTaskId) return;
    const listNow = plans[selectedDate] || [];
    const sourceNow = listNow.find(item => item.id === sourceTaskId);
    const targetNow = listNow.find(item => item.id === targetTaskId);
    if (sourceNow && targetNow && sourceNow.accountId !== targetNow.accountId) {
      await moveTaskToAccount(sourceTaskId, targetNow.accountId);
      return;
    }
    await savePlans(current => {
      const list = [...(current[selectedDate] || [])];
      const from = list.findIndex(item => item.id === sourceTaskId);
      const to = list.findIndex(item => item.id === targetTaskId);
      if (from < 0 || to < 0) throw new Error("A task changed while you were dragging. Refresh and try again.");
      if (list[from].accountId !== list[to].accountId) throw new Error("Tasks can only be reordered inside the same account column.");
      const [moved] = list.splice(from, 1);
      list.splice(to, 0, moved);
      return { ...current, [selectedDate]: list };
    }, "Task order updated.");
  };
  const carryTask = async (task) => {
    const sourceDate = selectedDate;
    const targetDate = carryDateForTask(task.id);
    if (!targetDate) { setError("Choose a target date first."); return; }
    if (targetDate <= sourceDate) { setError("Choose a date after the selected planning date."); return; }
    if (task.status === "completed") { setError("Completed tasks do not need to be carried forward."); return; }
    const saved = await savePlans(current => {
      const sourceTasks = current[sourceDate] || [];
      const sourceTask = sourceTasks.find(item => item.id === task.id);
      if (!sourceTask) throw new Error("This task is no longer present on the selected date. Refresh the planner and try again.");
      if (sourceTask.status === "completed") throw new Error("This task has already been completed and cannot be carried forward.");
      const targetTasks = current[targetDate] || [];
      const accountName = accounts.find(a => a.id === sourceTask.accountId)?.name || "This account";
      if (targetTasks.some(item => item.accountId === sourceTask.accountId)) {
        throw new Error(`${accountName} already has a task planned on ${targetDate}. Remove or move that assignment first.`);
      }
      if (targetTasks.some(item => item.topicId === sourceTask.topicId && item.accountId === sourceTask.accountId)) {
        throw new Error("This topic is already assigned to this account on the target date.");
      }
      const copied = {
        ...sourceTask,
        id: `carry-${Date.now()}-${sourceTask.accountId}-${Math.random().toString(36).slice(2, 9)}`,
        status: "not-started",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        carriedFrom: sourceDate,
      };
      return { ...current, [targetDate]: [...targetTasks, copied] };
    }, `Task carried forward to ${targetDate}.`);
  };
  const first=new Date(month.getFullYear(),month.getMonth(),1); const start=new Date(first); start.setDate(1-first.getDay());
  const cells=Array.from({length:42},(_,i)=>{const d=new Date(start);d.setDate(start.getDate()+i);return d;});
  const datesWithTasks=Object.keys(plans).filter(k=>(plans[k]||[]).length);
  const monthTasks=datesWithTasks.filter(k=>k.startsWith(`${month.getFullYear()}-${String(month.getMonth()+1).padStart(2,"0")}`)).reduce((n,k)=>n+(plans[k]||[]).length,0);
  const allOpen=Object.values(plans).flat().filter(t=>t.status!=="completed").length;
  const taskName=(task)=>topics.find(t=>t.id===task.topicId)?.name||"Topic no longer available";
  if(loading)return <div className="animation-daily-planner"><div className="command-loading">Loading daily planner…</div></div>;
  return <div className="animation-daily-planner">
    <style>{`
      .animation-daily-planner { --planner-gap: 12px; }
      .animation-daily-planner .calendar-summary-row { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:var(--planner-gap); margin:14px 0; }
      .animation-daily-planner .command-metric { min-width:0; padding:14px 16px; border-radius:10px; }
      .animation-daily-planner .daily-planner-layout { gap:14px !important; }
      .animation-daily-planner .command-panel { min-width:0; padding:16px; border-radius:12px; }
      .animation-daily-planner .daily-planner-calendar { margin:0; }
      .animation-daily-planner .calendar-toolbar { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin-bottom:12px; }
      .animation-daily-planner .daily-planner-add { display:grid; grid-template-columns:minmax(0,1fr); align-items:stretch; gap:14px; padding:14px; margin:0 0 14px; border-radius:10px; }
      .animation-daily-planner .daily-planner-topic-picker, .animation-daily-planner .daily-planner-account-picker { min-width:0; margin:0; }
      .animation-daily-planner .daily-planner-topic-list { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:7px; margin-top:9px; max-height:190px; overflow-y:auto; padding:2px 4px 2px 2px; }
      .animation-daily-planner .daily-planner-topic-option { box-sizing:border-box; display:flex; align-items:flex-start; gap:9px; min-width:0; padding:9px 11px; border:1px solid var(--border, #334155); border-radius:8px; background:var(--panel-subtle, rgba(148,163,184,.04)); cursor:pointer; line-height:1.35; }
      .animation-daily-planner .daily-planner-topic-option.is-selected { border-color:var(--accent, #60a5fa); background:var(--surface-2, rgba(59,130,246,.12)); }
      .animation-daily-planner .daily-planner-topic-option input { flex:0 0 auto; margin:2px 0 0; }
      .animation-daily-planner .daily-planner-topic-option span { min-width:0; overflow-wrap:anywhere; }
      .animation-daily-planner .daily-planner-account-picker > div { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin-top:9px; }
      .animation-daily-planner .daily-planner-account-option { box-sizing:border-box; display:flex; align-items:center; gap:8px; min-width:0; padding:9px 11px; border:1px solid var(--border, #334155); border-radius:8px; background:var(--panel-subtle, rgba(148,163,184,.04)); cursor:pointer; }
      .animation-daily-planner .daily-planner-account-option.is-selected { border-color:var(--accent, #60a5fa); background:var(--surface-2, rgba(59,130,246,.12)); }
      .animation-daily-planner .daily-planner-account-option.is-disabled { opacity:.48; cursor:not-allowed; }
      .animation-daily-planner .daily-planner-account-option span { min-width:0; overflow-wrap:anywhere; }
      .animation-daily-planner .daily-planner-add-action { display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
      .animation-daily-planner .daily-planner-account-columns { display:flex !important; gap:12px !important; align-items:stretch !important; overflow-x:auto; overflow-y:hidden; padding:2px 2px 12px; scroll-snap-type:x proximity; }
      .animation-daily-planner .daily-planner-account-column { box-sizing:border-box; flex:0 0 248px; width:248px; min-width:248px !important; display:flex; flex-direction:column; gap:10px; padding:12px !important; border-radius:10px !important; scroll-snap-align:start; }
      .animation-daily-planner .daily-planner-account-column > div:first-child { min-height:32px; margin:0 0 2px !important; padding-bottom:9px; border-bottom:1px solid var(--border, #334155); }
      .animation-daily-planner .daily-planner-task { box-sizing:border-box; width:100%; min-width:0; display:flex; flex-direction:column; gap:10px; margin:0 !important; padding:11px !important; border-radius:9px; }
      .animation-daily-planner .daily-planner-task-top { display:flex; align-items:flex-start; gap:8px; min-width:0; }
      .animation-daily-planner .daily-planner-task-top > div { flex:1; min-width:0; }
      .animation-daily-planner .daily-planner-account-name small { display:block; margin:0 0 5px; line-height:1.3; }
      .animation-daily-planner .daily-planner-task-title { display:block; width:100%; min-width:0; text-align:left; line-height:1.4; overflow-wrap:anywhere; }
      .animation-daily-planner .daily-planner-task-controls { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:7px; align-items:center; }
      .animation-daily-planner .daily-planner-task-controls select, .animation-daily-planner .daily-planner-task-controls input { box-sizing:border-box; width:100%; min-width:0; max-width:100%; }
      .animation-daily-planner .daily-planner-task-controls .command-secondary { grid-column:1 / -1; width:100%; min-height:34px; }
      .animation-daily-planner .daily-planner-account-column .command-empty { box-sizing:border-box; width:100%; margin:0; padding:14px 10px !important; min-height:82px !important; display:flex; align-items:center; justify-content:center; text-align:center; border-radius:8px; }
      .animation-daily-planner .daily-planner-history { margin-top:14px; }
      .animation-daily-planner .daily-planner-history-list { display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); gap:8px; }
      @media (max-width:900px) { .animation-daily-planner .daily-planner-account-picker > div { grid-template-columns:repeat(2,minmax(0,1fr)); } }
      @media (max-width:640px) { .animation-daily-planner .calendar-summary-row { grid-template-columns:repeat(3,minmax(0,1fr)); gap:7px; } .animation-daily-planner .command-metric { padding:10px; } .animation-daily-planner .command-panel { padding:12px; } .animation-daily-planner .daily-planner-topic-list { grid-template-columns:1fr; max-height:180px; } .animation-daily-planner .daily-planner-account-picker > div { grid-template-columns:repeat(2,minmax(0,1fr)); } .animation-daily-planner .daily-planner-account-column { flex-basis: min(82vw, 280px); width:min(82vw,280px); min-width:min(82vw,280px) !important; } }
    `}</style>
    <div className="command-heading-row"><div><div className="command-eyebrow">VIGNANIKAHUB / ANIMATION WORKSPACE</div><h1>2D Animation Daily Planner</h1><p>Plan what you'll work on each day and distribute one topic to each account.</p></div><div className="command-actions"><button className="command-secondary" onClick={()=>onOpenTopic(null)}>Open Animation Content ↗</button><button className="command-primary" onClick={()=>{setSelectedDate(todayKey);setMonth(new Date());}}>Today</button></div></div>
    {error&&<div className="command-error">{error}<button onClick={()=>setError("")}>×</button></div>}{message&&<div className="daily-planner-message">{message}</div>}
    <div className="calendar-summary-row"><div className="command-metric"><span className="command-metric-label">PLANNED THIS MONTH</span><strong>{monthTasks}</strong><small>Account work assignments</small></div><div className="command-metric"><span className="command-metric-label">TODAY'S COMPLETED</span><strong>{(plans[todayKey]||[]).filter(t=>t.status==="completed").length}</strong><small>Tasks marked completed</small></div><div className="command-metric"><span className="command-metric-label">OPEN TASKS</span><strong>{allOpen}</strong><small>Across all planned dates</small></div></div>
    <div className="daily-planner-layout" style={{display:"grid",gridTemplateColumns:"minmax(0, 1fr)",gap:14}}>
      <section className="command-panel daily-planner-calendar"><div className="calendar-toolbar"><div className="calendar-month-control"><button onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}>‹</button><h2>{month.toLocaleDateString(undefined,{month:"long",year:"numeric"})}</h2><button onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}>›</button></div><span className="daily-planner-hint">Select a date · Drag task cards here to move them</span></div><div className="calendar-weekdays">{["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(x=><span key={x}>{x}</span>)}</div><div className="calendar-grid">{cells.map(d=>{const k=keyOf(d);const count=(plans[k]||[]).length;return <button key={k} className={`calendar-day daily-planner-day ${d.getMonth()===month.getMonth()?"":"is-outside"} ${k===selectedDate?"is-selected":""} ${k===todayKey?"is-today":""}`} onClick={()=>setSelectedDate(k)} onDragOver={e=>{if(draggedTaskId){e.preventDefault();setDragOverDate(k);}}} onDragLeave={()=>setDragOverDate(current=>current===k?null:current)} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData("text/plain")||draggedTaskId;setDragOverDate(null);setDraggedTaskId(null);moveTaskToDate(id,k);}} style={dragOverDate===k?{outline:"2px dashed var(--accent, #60a5fa)",outlineOffset:2,background:"var(--surface-2, rgba(59,130,246,.14))"}:undefined}><span className="calendar-day-number">{d.getDate()}</span>{count>0&&<span className="daily-planner-day-count">{count} task{count===1?"":"s"}</span>}<span className="daily-planner-day-dots">{(plans[k]||[]).slice(0,4).map((t,i)=><i key={t.id} className={t.status==="completed"?"is-done":t.status==="in-progress"?"is-active":""}/>)}</span></button>;})}</div><div className="calendar-legend"><span>● Planned</span><span>● In progress</span><span>● Completed</span></div></section>
      <section className="command-panel daily-planner-day-panel" style={{minWidth:0}}>
        <div className="command-panel-heading"><div><h2>{new Date(`${selectedDate}T12:00:00`).toLocaleDateString(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</h2><p>{activeDayTasks.length} active · {completedCount} completed · {inProgressCount} in progress · Drag cards between account columns to reassign.</p></div><span className="command-count">{activeDayTasks.length}</span></div>
        <div className="daily-planner-add">
          <div className="daily-planner-topic-picker">
            <strong>Topics waiting for animation generation</strong>
            {readyTopics.length>0?<div className="daily-planner-topic-list" role="radiogroup" aria-label="Choose a topic">{readyTopics.map(t=><label key={t.id} className={`daily-planner-topic-option ${topicId===t.id?"is-selected":""}`}><input type="radio" name="daily-planner-topic" value={t.id} checked={topicId===t.id} onChange={()=>setTopicId(t.id)}/><span>{t.name}</span></label>)}</div>:<small className="daily-planner-muted">No topics currently meet the readiness rule (Script & Speech complete; Animation Generated pending).</small>}
          </div>
          <div className="daily-planner-account-picker">
            <strong>Assign account(s) — one topic per account per day</strong>
            <div>{accounts.map(a=>{const selected=accountIds.includes(a.id);const unavailable=assignedAccountIds.has(a.id)&&!selected;return <label key={a.id} className={`daily-planner-account-option ${selected?"is-selected":""} ${unavailable?"is-disabled":""}`}><input type="checkbox" checked={selected} disabled={unavailable} onChange={e=>setAccountIds(old=>e.target.checked?[...old,a.id]:old.filter(x=>x!==a.id))}/><span>{a.name}{unavailable?" · Assigned":""}</span></label>;})}</div>
          </div>
          <div className="daily-planner-add-action"><button className="command-primary" disabled={saving||!topicId||!accountIds.length} onClick={addAssignments}>＋ Add to this day</button><small className="daily-planner-muted">Select one topic, then choose one or more available accounts.</small></div>
        </div>
        <div className="daily-planner-account-columns">
          {(accounts||[]).map(account=>{
            const accountTasks=dayTasks.filter(task=>task.accountId===account.id);
            const activeTasks=accountTasks.filter(task=>task.status!=="completed");
            const completedTasks=accountTasks.filter(task=>task.status==="completed");
            const completedKey=`${selectedDate}::${account.id}`;
            const completedExpanded=!!expandedCompletedDates[completedKey];
            return <section key={account.id} className="daily-planner-account-column" onDragOver={e=>{if(draggedTaskId){e.preventDefault();e.dataTransfer.dropEffect="move";setDragOverTaskId(`account:${account.id}`);}}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDragOverTaskId(current=>current===`account:${account.id}`?null:current);}} onDrop={e=>{e.preventDefault();e.stopPropagation();const id=e.dataTransfer.getData("text/plain")||draggedTaskId;setDraggedTaskId(null);setDragOverTaskId(null);if(id)moveTaskToAccount(id,account.id);}} style={{minWidth:230,border:"1px solid var(--border, #334155)",borderRadius:12,padding:10,background:dragOverTaskId===`account:${account.id}`?"var(--surface-2, rgba(59,130,246,.12))":"var(--panel-subtle, rgba(148,163,184,.04))",outline:dragOverTaskId===`account:${account.id}`?"2px dashed var(--accent, #60a5fa)":undefined,outlineOffset:2}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:10}}><strong style={{fontSize:14}}>{account.name}</strong><span className="command-count">{activeTasks.length}</span></div>
              {activeTasks.length?activeTasks.map(task=><article className="daily-planner-task" key={task.id} draggable={!saving} onDragStart={e=>{setDraggedTaskId(task.id);e.dataTransfer.effectAllowed="move";e.dataTransfer.setData("text/plain",task.id);}} onDragEnd={()=>{setDraggedTaskId(null);setDragOverDate(null);setDragOverTaskId(null);}} onDragOver={e=>{if(draggedTaskId&&draggedTaskId!==task.id){e.preventDefault();setDragOverTaskId(task.id);}}} onDragLeave={()=>setDragOverTaskId(current=>current===task.id?null:current)} onDrop={e=>{e.preventDefault();e.stopPropagation();const id=e.dataTransfer.getData("text/plain")||draggedTaskId;setDragOverTaskId(null);setDraggedTaskId(null);if(id)reorderDayTasks(id,task.id);}} style={{marginBottom:9,cursor:"grab",opacity:draggedTaskId===task.id?0.5:1,outline:dragOverTaskId===task.id?"2px dashed var(--accent, #60a5fa)":undefined,outlineOffset:2}}><div className="daily-planner-task-top"><div><span className="daily-planner-account-name"><small>Drag to reorder or another account</small></span><button className="daily-planner-task-title" onClick={()=>onOpenTopic(task.topicId)}>{taskName(task)}</button></div><button className="daily-planner-remove" onClick={()=>removeTask(task.id)} title="Remove assignment">×</button></div><div className="daily-planner-task-controls"><select value={task.status||"not-started"} onChange={e=>updateTask(task.id,{status:e.target.value})}><option value="not-started">Not Started</option><option value="in-progress">In Progress</option><option value="completed">Completed</option></select><input type="date" value={carryDateForTask(task.id)} onChange={e=>setCarryDates(current=>({...current,[`${selectedDate}::${task.id}`]:e.target.value}))} aria-label={`Carry forward date for ${taskName(task)}`} min={defaultCarryDate}/><button className="command-secondary" disabled={saving||task.status==="completed"} onClick={()=>carryTask(task)}>Carry forward</button></div></article>):<div className="command-empty"><span>{accountTasks.length?"Completed assignment is shown below":"Drop a topic here"}</span></div>}
              {completedTasks.length>0&&<div style={{marginTop:8,borderTop:"1px solid var(--border, #334155)",paddingTop:6}}><button type="button" aria-expanded={completedExpanded} onClick={()=>setExpandedCompletedDates(current=>({...current,[completedKey]:!current[completedKey]}))} style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:"8px 4px",border:0,background:"transparent",color:"var(--text, inherit)",cursor:"pointer",textAlign:"left"}}><strong style={{fontSize:12}}>✓ Completed ({completedTasks.length})</strong><span>{completedExpanded?"⌃":"⌄"}</span></button>{completedExpanded&&completedTasks.map(task=><article className="daily-planner-task" key={task.id} style={{marginBottom:8,opacity:.86}}><button className="daily-planner-task-title" onClick={()=>onOpenTopic(task.topicId)}>{taskName(task)}</button><div className="daily-planner-task-controls"><select value={task.status||"completed"} onChange={e=>updateTask(task.id,{status:e.target.value})}><option value="not-started">Not Started</option><option value="in-progress">In progress</option><option value="completed">Completed</option></select><button className="daily-planner-remove" onClick={()=>removeTask(task.id)} title="Remove assignment">×</button></div></article>)}</div>}
            </section>;
          })}
        </div>
        {accounts.length===0&&<div className="command-empty"><strong>No accounts configured</strong><span>Add your creator accounts before planning daily assignments.</span></div>}
      </section>
    </div>
    <section className="command-panel daily-planner-history"><div className="command-panel-heading"><div><h2>Planning history</h2><p>All dates with planned work — select a date to review or update it.</p></div><span className="command-count">{datesWithTasks.length}</span></div><div className="daily-planner-history-list">{datesWithTasks.sort().reverse().slice(0,30).map(date=><button key={date} onClick={()=>{setSelectedDate(date);const d=new Date(`${date}T12:00:00`);setMonth(new Date(d.getFullYear(),d.getMonth(),1));}}><strong>{new Date(`${date}T12:00:00`).toLocaleDateString(undefined,{day:"numeric",month:"short",year:"numeric"})}</strong><span>{(plans[date]||[]).length} assignments</span><small>{(plans[date]||[]).filter(t=>t.status==="completed").length} completed</small></button>)}</div></section>
    {saving&&<div className="calendar-saving">Saving daily plan to Firebase…</div>}
  </div>;
}

function AppIcon({ name }) {
  const paths = {
    animationCommand: (<><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>),
    ledger: (<><path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2V5z" /><path d="M8 7h6M8 11h6" /></>),
    animation: (<><circle cx="12" cy="12" r="9" /><path d="M10 8.5l6 3.5-6 3.5z" /></>),
    flow: (<><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6" /><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>),
    schedule: (<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>),
    animationSchedule: (<><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M8 14h3M8 17h6" /></>),
    envgen: (<><path d="M3 20l6-10 4 6 3-4 5 8H3z" /><circle cx="17" cy="7" r="2" /></>),
    scenegen: (<><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-8 9" /></>),
    videogen: (<><rect x="3" y="5" width="14" height="14" rx="2" /><path d="M17 10l4-2v8l-4-2" /></>),
  };
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name]}
    </svg>
  );
}

const HOME_APPS = [
  { id: "animationCommand", tag: "OVERVIEW", title: "Animation Command Center", desc: "See production priorities, pipeline health, and publishing progress in one place." },
  { id: "animationDailyPlanner", tag: "PLAN", title: "2D Animation Daily Planner", desc: "Choose daily topics, assign accounts, and track your work." },
  { id: "ledger", tag: "TRACK", title: "Production Ledger", desc: "Track topics, accounts, and pipeline phases end to end." },
  { id: "animation", tag: "TRACK", title: "Animation Channel Content", desc: "A clone of the Production Ledger for the animation channel, with its own separate topics and accounts." },
  { id: "flow", tag: "PLAN", title: "Flow Credits Planner", desc: "Split a script's scenes across your Google Flow accounts and track credits." },
  { id: "schedule", tag: "PUBLISH", title: "Upload Schedule", desc: "Calendar and list of planned and actual YouTube upload dates." },
  { id: "animationSchedule", tag: "PUBLISH", title: "2D Animation Upload Schedule", desc: "Daily Shorts upload calendar for the 2D Animation channel." },
  { id: "envgen", tag: "GENERATE", title: "Environment Prompt Generator", desc: "Fill in environment name/prompt pairs and get the full Flow master template." },
  { id: "scenegen", tag: "GENERATE", title: "Scene Image Prompt Generator", desc: "Paste your scene prompts and get the batch-processing master template." },
  { id: "videogen", tag: "GENERATE", title: "Image-to-Video Prompt Generator", desc: "Paste your S# video prompts and get the Phase 7 master template." },
];

function HomePage({ onNavigate }) {
  return (
    <div className="studio-home-page" style={{ minHeight: "100vh", background: "radial-gradient(1200px 600px at 10% -10%, #1a2c3a 0%, #14212B 55%), #14212B", color: "#E9E1CC", fontFamily: "'Inter', sans-serif", padding: "72px 24px 48px" }}>
      <div style={{ maxWidth: 1180, margin: "0 auto", textAlign: "center" }}>
        <div className="home-eyebrow">HISTORY YOUTUBE CONTENT</div>
        <h1 style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: 40, fontWeight: 600, margin: "0 0 10px" }}>Production Home</h1>
        <p style={{ color: "#8FA5B3", fontSize: 14, margin: "0 0 28px" }}>Pick a workspace to jump into.</p>
        <CountdownTimer />
        <div className="home-section-label">WORKSPACES</div>
        <div className="home-grid">
          {HOME_APPS.map((a, i) => (
            <button key={a.id} className="home-tile" onClick={() => onNavigate(a.id)} style={{ animationDelay: `${i * 70}ms` }}>
              <div className="home-tile-icon"><AppIcon name={a.id} /></div>
              <div className="home-tile-tag">{a.tag}</div>
              <div className="home-tile-title">{a.title}</div>
              <div className="home-tile-desc">{a.desc}</div>
              <div className="home-tile-cta">Open <span>→</span></div>
            </button>
          ))}
        </div>
        <div style={{ marginTop: 44, fontSize: 11, color: "#5A6E7C", letterSpacing: 1 }}>CHARITRIKA · చరిత్రిక</div>
      </div>
    </div>
  );
}

function NavShell({ page, onNavigate, theme, onToggleTheme, collapsed, onToggleCollapsed }) {
  const [open, setOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  useEffect(() => { const handler = (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); setCommandOpen((value) => !value); } if (event.key === "Escape") setCommandOpen(false); }; window.addEventListener("keydown", handler); return () => window.removeEventListener("keydown", handler); }, []);
  const groups = [
    { label: "WORKSPACE", items: [
      { id: "home", label: "Overview", glyph: "⌂" },
      { id: "animationCommand", label: "Animation Command Center", glyph: "▦" },
      { id: "animationDailyPlanner", label: "2D Animation Daily Planner", glyph: "☷" },
      { id: "ledger", label: "Production Ledger", glyph: "▤" },
      { id: "animation", label: "Animation Content", glyph: "▶" },
    ]},
    { label: "PUBLISHING", items: [
      { id: "schedule", label: "Upload Schedule", glyph: "▦" },
      { id: "animationSchedule", label: "2D Animation Schedule", glyph: "▦" },
    ]},
    { label: "TOOLS", items: [
      { id: "flow", label: "Flow Credits Planner", glyph: "◈" },
      { id: "envgen", label: "Environment Prompts", glyph: "◇" },
      { id: "scenegen", label: "Scene Image Prompts", glyph: "▧" },
      { id: "videogen", label: "Image-to-Video Prompts", glyph: "▷" },
    ]},
  ];
  const pageTitle = groups.flatMap((g) => g.items).find((item) => item.id === page)?.label || "Creator Studio";
  const closeAndNavigate = (id) => { onNavigate(id); setOpen(false); };
  return (
    <>
      <button className="studio-mobile-menu" onClick={() => setOpen((v) => !v)} aria-label="Toggle navigation" aria-expanded={open}>
        <span /><span /><span />
      </button>
      {open && <button className="studio-nav-scrim" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      {commandOpen && <div className="quick-command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCommandOpen(false); }}><section className="quick-command-dialog" role="dialog" aria-modal="true" aria-label="Quick command center"><div className="quick-command-head"><div><span>VIGNANIKAHUB / QUICK ACTIONS</span><h2>Command Center</h2></div><button onClick={() => setCommandOpen(false)} aria-label="Close">×</button></div><p>Jump to a workspace. Shortcut: Ctrl / ⌘ + K</p>{[{id:"animationCommand",name:"Executive Dashboard",hint:"Overview and production health"},{id:"animation",name:"Advanced Kanban Board",hint:"Manage animation workflow"},{id:"animationDailyPlanner",name:"2D Animation Daily Planner",hint:"Plan daily work across accounts"},{id:"animationSchedule",name:"Upload Schedule",hint:"Publishing plan"},{id:"home",name:"Workspace Home",hint:"All creator tools"}].map((item,index)=><button key={item.id} className="quick-command-item" onClick={() => { onNavigate(item.id); setCommandOpen(false); }}><span className="quick-command-index">0{index+1}</span><span><strong>{item.name}</strong><small>{item.hint}</small></span><kbd>↵</kbd></button>)}</section></div>}
      <aside className={`studio-sidebar${open ? " is-open" : ""}${collapsed ? " is-collapsed" : ""}`}>
        <div className="studio-brand">
          <img src={logoUrl} alt="VIGNANIKAHUB" />
          <div><strong>Creator Studio</strong><span>CONTENT WORKSPACE</span></div>
          <button className="studio-collapse-toggle" type="button" onClick={onToggleCollapsed} title={collapsed ? "Expand Creator Studio" : "Collapse Creator Studio"} aria-label={collapsed ? "Expand Creator Studio navigation" : "Collapse Creator Studio navigation"}>{collapsed ? "»" : "«"}</button>
        </div>
        <div className="studio-workspace-chip"><span className="studio-workspace-dot" /> Personal workspace <span className="studio-chevron">⌄</span></div>
        <nav className="studio-nav">
          {groups.map((group) => (
            <section className="studio-nav-group" key={group.label}>
              <div className="studio-nav-label">{group.label}</div>
              {group.items.map((item) => (
                <button key={item.id} title={collapsed ? item.label : undefined} aria-label={item.label} className={`studio-nav-item${page === item.id ? " is-active" : ""}`} onClick={() => closeAndNavigate(item.id)}>
                  <span className="studio-nav-glyph">{item.glyph}</span><span className="studio-nav-text">{item.label}</span>
                  {page === item.id && <span className="studio-nav-active-dot" />}
                </button>
              ))}
            </section>
          ))}
        </nav>
        <div className="studio-sidebar-footer">
          <div className="studio-sync-indicator"><span /> Firebase workspace synced</div>
          <div className="studio-sidebar-footnote">VIGNANIKAHUB · CREATOR TOOLS</div>
        </div>
      </aside>
      <header className="studio-topbar">
        <div className="studio-breadcrumb"><span>Workspace</span><b>/</b><strong>{pageTitle}</strong></div>
        <div className="studio-topbar-actions">
          <span className="studio-topbar-status"><i /> All changes sync automatically</span>
          <button className="studio-command-trigger" onClick={() => setCommandOpen(true)} title="Quick command center (Ctrl+K)"><span>⌕</span><small>Quick actions</small><kbd>⌘ K</kbd></button>
          <button className="studio-theme-toggle" onClick={onToggleTheme} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
            <span>{theme === "dark" ? "☼" : "☾"}</span><small>{theme === "dark" ? "Dark" : "Light"}</small>
          </button>
          <img className="studio-topbar-avatar" src={logoUrl} alt="Workspace" />
        </div>
      </header>
    </>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  const [page, setPage] = useState("home");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [focusTopicId, setFocusTopicId] = useState(null);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem("vignanika-studio-theme") === "light" ? "light" : "dark"; }
    catch { return "dark"; }
  });

  const openTopicInLedger = (topicId) => {
    setFocusTopicId(topicId);
    setPage("ledger");
  };

  const openAnimationTopic = (topicId) => {
    setFocusTopicId(topicId);
    setPage("animation");
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setUser(u));
    return unsub;
  }, []);

  useEffect(() => {
    try { localStorage.setItem("vignanika-studio-theme", theme); } catch { /* storage may be unavailable */ }
    document.documentElement.dataset.studioTheme = theme;
  }, [theme]);

  if (user === undefined) {
    return <div className={`studio-loading theme-${theme}`} />;
  }
  if (!user) {
    return <LoginScreen theme={theme} onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} />;
  }
  return (
    <div className={`studio-app theme-${theme}${sidebarCollapsed ? " is-sidebar-collapsed" : ""}`} data-theme={theme}>
      <NavShell page={page} onNavigate={setPage} theme={theme} collapsed={sidebarCollapsed} onToggleCollapsed={() => setSidebarCollapsed((value) => !value)} onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} />
      <main className="studio-main">
        <div key={page} className={`page-transition studio-page-content${page.startsWith("animation") ? " animation-workspace" : ""}`}>
          {page === "home" && <HomePage onNavigate={setPage} />}
          {page === "animationCommand" && <AnimationCommandCenter user={user} onNavigate={setPage} onOpenTopic={openAnimationTopic} />}
          {page === "animationDailyPlanner" && <AnimationDailyPlanner user={user} onOpenTopic={(topicId) => { if (topicId) openAnimationTopic(topicId); else setPage("animation"); }} />}
          {page === "ledger" && <Tracker user={user} focusTopicId={focusTopicId} onFocusConsumed={() => setFocusTopicId(null)} />}
          {page === "animation" && <Tracker user={user} variant="animation" focusTopicId={focusTopicId} onFocusConsumed={() => setFocusTopicId(null)} />}
          {page === "flow" && <FlowPlanner user={user} />}
          {page === "schedule" && <SchedulePage user={user} onOpenTopic={openTopicInLedger} />}
          {page === "animationSchedule" && <AnimationUploadCalendar user={user} onOpenTopic={(topicId) => { if (topicId) setFocusTopicId(topicId); setPage("animation"); }} />}
          {page === "envgen" && <EnvPromptGenerator user={user} />}
          {page === "scenegen" && <ScenePromptGenerator user={user} />}
          {page === "videogen" && <VideoPromptGenerator user={user} />}
        </div>
      </main>
    </div>
  );
}
