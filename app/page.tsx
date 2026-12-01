'use client';

import React, {useState, useEffect, useRef, useCallback} from 'react';
import {
  Download,
  FileSpreadsheet,
  Sun,
  Moon,
  RotateCcw,
  Plus,
  CheckCircle2,
  Upload,
  Trash2,
  KeyRound,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import {
  CategoryId,
  NoteEntry,
  AIInsightSummary,
  RelatedNewsItem,
  INITIAL_NOTES,
  INITIAL_INSIGHTS,
  INITIAL_NEWS,
  getCurrentJSTDateParts,
  sanitizeNoteEntries,
  inferCategoryAndTagsLocal,
} from '@/lib/chrononote-data';
import QuickCaptureBar from '@/components/QuickCaptureBar';
import AnalyticsDashboard from '@/components/AnalyticsDashboard';
import RecordsTimelineAndCalendar from '@/components/RecordsTimelineAndCalendar';
import AIInsightsAndNewsPanel from '@/components/AIInsightsAndNewsPanel';

const STORAGE_KEY_NOTES = 'chrononote_entries_v1';
const STORAGE_KEY_INSIGHTS = 'chrononote_insights_v1';
const STORAGE_KEY_NEWS = 'chrononote_news_v1';
const STORAGE_KEY_GROUNDING = 'chrononote_grounding_v1';
const STORAGE_KEY_THEME = 'chrononote_theme_v1';
const STORAGE_KEY_API_KEY = 'chrononote_gemini_api_key_v1';

function safeSetStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch (e) {
    console.error(`LocalStorage save error (${key}):`, e);
  }
}

const EMPTY_INSIGHTS: AIInsightSummary = {
  updatedAt: '未解析',
  headline: '記録データがまだありません',
  overview:
    '上のクイック記録エリアから日々のメモやアイデアを追加すると、Gemini APIが関心トレンドや分野間のつながりを自動分析します。',
  keyThemes: [],
  actionSuggestion:
    'まずは最初のメモを記録し、「AIトレンド＆ニュース分析」ボタンを押してみてください。',
};

export default function ChronoNotePage() {
  const [notes, setNotes] = useState<NoteEntry[]>(INITIAL_NOTES);
  const [insights, setInsights] = useState<AIInsightSummary>(INITIAL_INSIGHTS);
  const [news, setNews] = useState<RelatedNewsItem[]>(INITIAL_NEWS);
  const [groundingLinks, setGroundingLinks] = useState<
    {title: string; uri: string}[]
  >([]);
  const [groundedSummaryText, setGroundedSummaryText] = useState<string>('');
  const [activeQueryTopic, setActiveQueryTopic] = useState<string>('');
  const [hasFetchedLiveAI, setHasFetchedLiveAI] = useState<boolean>(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  const [isHydrated, setIsHydrated] = useState(false);
  const [isDarkMode, setIsDarkMode] = useState(true);
  const [activeNavTab, setActiveNavTab] = useState<
    'timeline' | 'calendar' | 'dashboard' | 'insights'
  >('timeline');

  // Filters & View State
  const [viewMode, setViewMode] = useState<'timeline' | 'calendar'>('timeline');
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | 'ALL'>(
    'ALL'
  );
  const [selectedYearMonth, setSelectedYearMonth] = useState<string | 'ALL'>(
    'ALL'
  );
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Async AI states & UI Toast feedback
  const [classifyingCount, setClassifyingCount] = useState(0);
  const isAiClassifying = classifyingCount > 0;
  const [isRefreshingInsights, setIsRefreshingInsights] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastDeletedNote, setLastDeletedNote] = useState<{
    note: NoteEntry;
    index: number;
  } | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  // User-configured Gemini API key (persisted only in browser localStorage)
  const [customApiKey, setCustomApiKey] = useState<string>('');
  const [isApiKeyModalOpen, setIsApiKeyModalOpen] = useState<boolean>(false);
  const [apiKeyDraft, setApiKeyDraft] = useState<string>('');
  const [showApiKeyText, setShowApiKeyText] = useState<boolean>(false);

  const quickInputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (msg: string, options?: {preserveUndo?: boolean}) => {
      if (!options?.preserveUndo) {
        setLastDeletedNote(null);
      }
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      setStatusMessage(msg);
      toastTimerRef.current = setTimeout(() => {
        setStatusMessage(null);
        setLastDeletedNote(null);
        toastTimerRef.current = null;
      }, 4500);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  // Load persisted data from LocalStorage on mount (deferred via microtask to satisfy react-hooks/set-state-in-effect)
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const savedNotes = localStorage.getItem(STORAGE_KEY_NOTES);
        if (savedNotes !== null) {
          const parsed = JSON.parse(savedNotes);
          if (Array.isArray(parsed)) {
            setNotes(sanitizeNoteEntries(parsed));
          }
        }

        const savedInsights = localStorage.getItem(STORAGE_KEY_INSIGHTS);
        if (savedInsights !== null) {
          const parsedIns = JSON.parse(savedInsights);
          if (parsedIns && typeof parsedIns.headline === 'string') {
            setInsights(parsedIns);
          }
        }

        const savedNews = localStorage.getItem(STORAGE_KEY_NEWS);
        if (savedNews !== null) {
          const parsedNews = JSON.parse(savedNews);
          if (Array.isArray(parsedNews)) {
            setNews(parsedNews);
          }
        }

        const savedGrounding = localStorage.getItem(STORAGE_KEY_GROUNDING);
        if (savedGrounding !== null) {
          const parsedGrounding = JSON.parse(savedGrounding);
          if (parsedGrounding && typeof parsedGrounding === 'object') {
            if (Array.isArray(parsedGrounding.groundingLinks)) {
              setGroundingLinks(parsedGrounding.groundingLinks);
            }
            if (typeof parsedGrounding.groundedSummaryText === 'string') {
              setGroundedSummaryText(parsedGrounding.groundedSummaryText);
            }
            if (typeof parsedGrounding.activeQueryTopic === 'string') {
              setActiveQueryTopic(parsedGrounding.activeQueryTopic);
            }
          }
        }

        const savedTheme = localStorage.getItem(STORAGE_KEY_THEME);
        if (savedTheme === 'light') {
          setIsDarkMode(false);
          document.documentElement.classList.remove('dark');
        } else {
          setIsDarkMode(true);
          document.documentElement.classList.add('dark');
        }

        const savedApiKey = localStorage.getItem(STORAGE_KEY_API_KEY);
        if (savedApiKey && savedApiKey.trim()) {
          setCustomApiKey(savedApiKey.trim());
        }
      } catch (e) {
        console.error('LocalStorage load error:', e);
      } finally {
        if (!cancelled) {
          setIsHydrated(true);
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Save notes to LocalStorage whenever updated
  useEffect(() => {
    if (!isHydrated) return;
    safeSetStorage(STORAGE_KEY_NOTES, JSON.stringify(notes));
  }, [notes, isHydrated]);

  // Global keyboard shortcut: Cmd/Ctrl + K to focus Quick Input
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        quickInputRef.current?.focus({ preventScroll: true });
        quickInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  const getGeminiHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {'Content-Type': 'application/json'};
    if (customApiKey.trim()) {
      headers['x-gemini-api-key'] = customApiKey.trim();
    }
    return headers;
  }, [customApiKey]);

  // Refresh AI Insights & Related News via Gemini API + Google Search Grounding
  const handleRefreshInsights = useCallback(
    async (focusTopic?: string, currentNotesList?: NoteEntry[]) => {
      const targetNotes = currentNotesList || notes;
      if (targetNotes.length === 0) return;

      setIsRefreshingInsights(true);
      setInsightsError(null);

      try {
        const res = await fetch('/api/gemini/insights', {
          method: 'POST',
          headers: getGeminiHeaders(),
          body: JSON.stringify({
            notes: targetNotes.slice(0, 25),
            focusTopic: focusTopic || '',
          }),
        });

        const data = await res.json();

        if (!res.ok || data.error) {
          setInsightsError(
            data.error ||
              'Gemini APIによるトレンド分析・ニュース取得に失敗しました。'
          );
          return;
        }

        if (data.insights) {
          setInsights(data.insights);
          safeSetStorage(STORAGE_KEY_INSIGHTS, JSON.stringify(data.insights));
        }
        if (Array.isArray(data.news) && data.news.length > 0) {
          setNews(data.news);
          safeSetStorage(STORAGE_KEY_NEWS, JSON.stringify(data.news));
        }
        const nextLinks = Array.isArray(data.groundingLinks)
          ? data.groundingLinks
          : [];
        const nextSummary =
          typeof data.groundedSummaryText === 'string'
            ? data.groundedSummaryText
            : '';
        const nextQueryTopic =
          typeof data.queryTopic === 'string' ? data.queryTopic : '';

        setGroundingLinks(nextLinks);
        setGroundedSummaryText(nextSummary);
        setActiveQueryTopic(nextQueryTopic);
        safeSetStorage(
          STORAGE_KEY_GROUNDING,
          JSON.stringify({
            groundingLinks: nextLinks,
            groundedSummaryText: nextSummary,
            activeQueryTopic: nextQueryTopic,
          })
        );

        setHasFetchedLiveAI(true);
        showToast(
          focusTopic
            ? `「#${focusTopic}」のAIトレンド要約と最新Webニュースを取得しました`
            : data.partialWarning
            ? `一部警告: ${data.partialWarning}`
            : '保存メモをもとにAI関心トレンドと最新Webニュースを更新しました'
        );
      } catch (err) {
        console.error('Failed to fetch Gemini insights:', err);
        setInsightsError(
          'サーバー通信エラーが発生しました。ネットワーク接続を確認して再度お試しください。'
        );
      } finally {
        setIsRefreshingInsights(false);
      }
    },
    [notes, showToast, getGeminiHeaders]
  );

  const openApiKeyModal = () => {
    setApiKeyDraft(customApiKey);
    setShowApiKeyText(false);
    setIsApiKeyModalOpen(true);
  };

  const handleSaveApiKey = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = apiKeyDraft.trim();
    setCustomApiKey(trimmed);
    if (trimmed) {
      safeSetStorage(STORAGE_KEY_API_KEY, trimmed);
      showToast('Gemini APIキーをこのブラウザに保存しました');
    } else {
      try {
        localStorage.removeItem(STORAGE_KEY_API_KEY);
      } catch {
        // ignore
      }
      showToast('保存済みのAPIキーをクリアしました');
    }
    setInsightsError(null);
    setIsApiKeyModalOpen(false);
  };

  const handleClearApiKey = () => {
    setCustomApiKey('');
    setApiKeyDraft('');
    try {
      localStorage.removeItem(STORAGE_KEY_API_KEY);
    } catch {
      // ignore
    }
    setIsApiKeyModalOpen(false);
    showToast('保存済みのAPIキーを削除しました');
  };

  // Trigger real Gemini analysis when user clicks the "AIインサイト" tab (only auto-fetch on first click)
  const handleOpenInsightsTab = () => {
    setActiveNavTab('insights');
    const el = document.getElementById('insights-section');
    if (el) {
      el.scrollIntoView({behavior: 'smooth'});
    }
    if (!hasFetchedLiveAI && !isRefreshingInsights && notes.length > 0) {
      handleRefreshInsights();
    }
  };

  const toggleTheme = () => {
    const nextDark = !isDarkMode;
    setIsDarkMode(nextDark);
    if (nextDark) {
      document.documentElement.classList.add('dark');
      safeSetStorage(STORAGE_KEY_THEME, 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      safeSetStorage(STORAGE_KEY_THEME, 'light');
    }
  };

  const focusQuickInput = () => {
    if (quickInputRef.current) {
      // モバイルでキーボードを確実に開きつつスクロール競合を防ぐため、同期的にfocus(preventScroll)してからスクロールする
      quickInputRef.current.focus({ preventScroll: true });
      quickInputRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Add new note with instant local save + background Gemini classification enrichment
  const handleAddNote = async (payload: {
    content: string;
    category: CategoryId;
    tags: string[];
    aiNote: string;
    manualCategoryOverride: boolean;
  }) => {
    const now = new Date();
    const {yearMonth, dateStr, timeStr} = getCurrentJSTDateParts(now);
    const id = `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const newEntry: NoteEntry = {
      id,
      content: payload.content,
      category: payload.category,
      tags: payload.tags,
      createdAt: now.toISOString(),
      yearMonth,
      dateStr,
      timeStr,
      aiNote: payload.aiNote,
      isPinned: false,
      aiProcessed: false,
    };

    // 1. Optimistic 0-latency save
    setNotes((prev) => [newEntry, ...prev]);
    showToast(`「${payload.category}」に記録しました (${dateStr} ${timeStr})`);

    // 2. Background Gemini AI enrichment
    setClassifyingCount((c) => c + 1);
    try {
      const res = await fetch('/api/gemini/classify', {
        method: 'POST',
        headers: getGeminiHeaders(),
        body: JSON.stringify({text: payload.content}),
      });
      if (res.ok) {
        const aiData = await res.json();
        if (aiData && !aiData.error) {
          setNotes((prev) =>
            prev.map((item) => {
              if (item.id !== id || item.content !== payload.content) {
                return item;
              }
              const mergedTags = Array.from(
                new Set([...item.tags, ...(aiData.tags || [])])
              ).slice(0, 5);
              return {
                ...item,
                category: payload.manualCategoryOverride
                  ? item.category
                  : aiData.category || item.category,
                tags: mergedTags,
                aiNote: aiData.aiNote || item.aiNote,
                aiProcessed: aiData.source === 'gemini',
              };
            })
          );
        }
      }
    } catch {
      // Fallback already applied
    } finally {
      setClassifyingCount((c) => Math.max(0, c - 1));
    }
  };

  const handleDeleteNote = (id: string) => {
    const idx = notes.findIndex((n) => n.id === id);
    if (idx === -1) return;
    const deleted = notes[idx];
    setNotes((prev) => prev.filter((n) => n.id !== id));
    setLastDeletedNote({note: deleted, index: idx});
    showToast('記録を削除しました', {preserveUndo: true});
  };

  const handleUndoDelete = () => {
    if (!lastDeletedNote) return;
    const {note, index} = lastDeletedNote;
    setNotes((prev) => {
      if (prev.some((n) => n.id === note.id)) return prev;
      const next = [...prev];
      const insertAt = Math.min(index, next.length);
      next.splice(insertAt, 0, note);
      return next;
    });
    setLastDeletedNote(null);
    showToast('削除した記録を元に戻しました');
  };

  const handleTogglePin = (id: string) => {
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? {...n, isPinned: !n.isPinned} : n))
    );
  };

  const handleUpdateNote = (
    id: string,
    newContent: string,
    newCategory: CategoryId,
    newTags: string[]
  ) => {
    const finalTags =
      newTags.length > 0
        ? newTags
        : inferCategoryAndTagsLocal(newContent).tags;
    setNotes((prev) =>
      prev.map((n) =>
        n.id === id
          ? {
              ...n,
              content: newContent,
              category: newCategory,
              tags: finalTags,
            }
          : n
      )
    );
    showToast('記録を更新しました');
  };

  // Export JSON
  const handleExportJSON = () => {
    const exportPayload = {
      exportedAt: new Date().toISOString(),
      totalCount: notes.length,
      notes,
      insights,
      news,
    };
    const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chrononote-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`JSONファイルをエクスポートしました (${notes.length}件)`);
  };

  // Export CSV (with UTF-8 BOM for Excel compatibility)
  const handleExportCSV = () => {
    const headers = [
      'ID',
      '登録日時',
      '年月',
      '分野カテゴリ',
      'タグ',
      '記録内容',
      'AIインサイトメモ',
      'ピン留め',
    ];
    const escapeCsv = (str: string) =>
      `"${String(str ?? '').replace(/"/g, '""')}"`;

    const rows = notes.map((n) => [
      escapeCsv(n.id),
      escapeCsv(`${n.dateStr} ${n.timeStr}`),
      escapeCsv(n.yearMonth),
      escapeCsv(n.category),
      escapeCsv(n.tags.join(', ')),
      escapeCsv(n.content),
      escapeCsv(n.aiNote || ''),
      escapeCsv(n.isPinned ? 'Yes' : 'No'),
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.map(escapeCsv).join(','), ...rows.map((r) => r.join(','))].join(
        '\r\n'
      );

    const blob = new Blob([csvContent], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chrononote-records-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`CSVファイルをエクスポートしました (${notes.length}件)`);
  };

  // Import JSON
  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(String(event.target?.result || '{}'));
        const rawNotes = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.notes)
          ? parsed.notes
          : null;
        const sanitized = sanitizeNoteEntries(rawNotes);
        if (sanitized.length > 0) {
          setNotes(sanitized);
          if (
            parsed &&
            !Array.isArray(parsed) &&
            parsed.insights &&
            typeof parsed.insights.headline === 'string'
          ) {
            setInsights(parsed.insights);
            safeSetStorage(
              STORAGE_KEY_INSIGHTS,
              JSON.stringify(parsed.insights)
            );
          }
          if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.news)) {
            setNews(parsed.news);
            safeSetStorage(STORAGE_KEY_NEWS, JSON.stringify(parsed.news));
          }
          showToast(`${sanitized.length}件の記録をインポートしました`);
        } else {
          showToast('有効な記録データが見つかりませんでした');
        }
      } catch {
        showToast('JSONファイルの解析に失敗しました');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleResetSampleData = () => {
    setNotes(INITIAL_NOTES);
    setInsights(INITIAL_INSIGHTS);
    setNews(INITIAL_NEWS);
    setGroundingLinks([]);
    setGroundedSummaryText('');
    setActiveQueryTopic('');
    setHasFetchedLiveAI(false);
    safeSetStorage(STORAGE_KEY_NOTES, JSON.stringify(INITIAL_NOTES));
    safeSetStorage(STORAGE_KEY_INSIGHTS, JSON.stringify(INITIAL_INSIGHTS));
    safeSetStorage(STORAGE_KEY_NEWS, JSON.stringify(INITIAL_NEWS));
    safeSetStorage(
      STORAGE_KEY_GROUNDING,
      JSON.stringify({
        groundingLinks: [],
        groundedSummaryText: '',
        activeQueryTopic: '',
      })
    );
    setSelectedCategory('ALL');
    setSelectedYearMonth('ALL');
    setSearchQuery('');
    setConfirmResetOpen(false);
    showToast('初期サンプルデータを復元しました');
  };

  const handleClearAllData = () => {
    setNotes([]);
    setInsights(EMPTY_INSIGHTS);
    setNews([]);
    setGroundingLinks([]);
    setGroundedSummaryText('');
    setActiveQueryTopic('');
    setHasFetchedLiveAI(false);
    safeSetStorage(STORAGE_KEY_NOTES, JSON.stringify([]));
    safeSetStorage(STORAGE_KEY_INSIGHTS, JSON.stringify(EMPTY_INSIGHTS));
    safeSetStorage(STORAGE_KEY_NEWS, JSON.stringify([]));
    safeSetStorage(
      STORAGE_KEY_GROUNDING,
      JSON.stringify({
        groundingLinks: [],
        groundedSummaryText: '',
        activeQueryTopic: '',
      })
    );
    setSelectedCategory('ALL');
    setSelectedYearMonth('ALL');
    setSearchQuery('');
    setConfirmClearOpen(false);
    showToast('すべてのデータを削除し、クリーンな状態にしました');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors pb-20 md:pb-12">
      {/* Top Bar Contract: Strictly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800/90 bg-white/90 dark:bg-slate-950/90 backdrop-blur-md">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-x-8 gap-y-2.5 px-4 sm:px-6 py-3 md:py-3.5">
          {/* Zone 1: Brand Wordmark (single text element) */}
          <a
            href="#top"
            className="order-1 text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
          >
            ChronoNote
          </a>

          {/* Zone 2: 4 Single-line Navigation Links (visible on both mobile and desktop) */}
          <nav
            aria-label="メインナビゲーション"
            className="order-3 md:order-2 w-full md:w-auto flex items-center justify-between sm:justify-start gap-4 sm:gap-6 pt-2 md:pt-0 border-t border-slate-200/70 dark:border-slate-800/70 md:border-t-0 text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-400 overflow-x-auto"
          >
            <a
              href="#records-section"
              onClick={() => {
                setActiveNavTab('timeline');
                setViewMode('timeline');
              }}
              className={`hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-0.5 ${
                activeNavTab === 'timeline'
                  ? 'text-sky-500 dark:text-sky-400 font-semibold'
                  : ''
              }`}
            >
              タイムライン
            </a>
            <a
              href="#records-section"
              onClick={() => {
                setActiveNavTab('calendar');
                setViewMode('calendar');
              }}
              className={`hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-0.5 ${
                activeNavTab === 'calendar'
                  ? 'text-sky-500 dark:text-sky-400 font-semibold'
                  : ''
              }`}
            >
              カレンダー
            </a>
            <a
              href="#dashboard-section"
              onClick={() => setActiveNavTab('dashboard')}
              className={`hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 py-0.5 ${
                activeNavTab === 'dashboard'
                  ? 'text-sky-500 dark:text-sky-400 font-semibold'
                  : ''
              }`}
            >
              ダッシュボード
            </a>
            <button
              type="button"
              onClick={handleOpenInsightsTab}
              className={`hover:text-slate-900 dark:hover:text-slate-100 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer py-0.5 ${
                activeNavTab === 'insights'
                  ? 'text-sky-500 dark:text-sky-400 font-semibold'
                  : ''
              }`}
            >
              AIインサイト
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action Button */}
          <div className="order-2 md:order-3 flex items-center shrink-0">
            <button
              type="button"
              onClick={focusQuickInput}
              className="px-3.5 sm:px-4 py-1.5 sm:py-2 text-xs font-semibold text-slate-950 bg-sky-500 hover:bg-sky-400 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              クイック記録 (⌘K)
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Container */}
      <main
        id="top"
        className="max-w-[1360px] mx-auto px-4 sm:px-6 pt-6 space-y-8"
      >
        {/* Workspace Utility Bar: Intro + Data Export/Import + Dark Mode Toggle */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800/80">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight text-balance">
              パーソナル記録＆AIトレンド分析ワークスペース
            </h1>
            <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              日々の思いつき・仕事・学習・健康メモをキーボードや音声入力で1秒ストック。Gemini APIとGoogle検索連携で関心トレンドと最新ニュースを自動分析します。
            </p>
          </div>

          {/* Data Management & Theme Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleOpenInsightsTab}
              disabled={isRefreshingInsights}
              className="md:hidden px-3 py-1.5 rounded-lg bg-sky-500/15 text-sky-400 border border-sky-500/30 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              AIインサイト分析
            </button>

            <button
              type="button"
              onClick={handleExportJSON}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-sky-400" />
              <span>Download JSON</span>
            </button>

            <button
              type="button"
              onClick={handleExportCSV}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
              <span>Download CSV</span>
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={handleImportJSON}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-slate-400" />
              <span>JSON読込</span>
            </button>

            {!confirmResetOpen ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmClearOpen(false);
                  setConfirmResetOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>サンプル復元</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-amber-500/40">
                <span className="text-xs text-amber-700 dark:text-amber-400 whitespace-nowrap">
                  初期データに戻しますか？
                </span>
                <button
                  type="button"
                  onClick={handleResetSampleData}
                  className="px-2 py-0.5 rounded bg-amber-500 text-slate-950 text-xs font-semibold cursor-pointer"
                >
                  実行
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="px-2 py-0.5 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            {!confirmClearOpen ? (
              <button
                type="button"
                onClick={() => {
                  setConfirmResetOpen(false);
                  setConfirmClearOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-rose-500/10 hover:border-rose-500/40 text-xs font-medium text-rose-500 dark:text-rose-400 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>全データクリア</span>
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 px-2.5 py-1 rounded-lg border border-rose-500/40">
                <span className="text-xs text-rose-700 dark:text-rose-400 whitespace-nowrap">
                  全データを削除しますか？
                </span>
                <button
                  type="button"
                  onClick={handleClearAllData}
                  className="px-2 py-0.5 rounded bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                >
                  全削除
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="px-2 py-0.5 text-xs text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={openApiKeyModal}
              className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                customApiKey
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
              title="Gemini APIキー設定"
            >
              <KeyRound className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
              <span>APIキー</span>
              {customApiKey && (
                <span
                  className="w-1.5 h-1.5 rounded-full bg-emerald-500"
                  aria-label="設定済"
                />
              )}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
              aria-label="テーマ切り替え"
              title={isDarkMode ? 'ライトモードに切替' : 'ダークモードに切替'}
            >
              {isDarkMode ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4 text-slate-700" />
              )}
            </button>
          </div>
        </div>

        {/* Status Toast Notification */}
        {statusMessage && (
          <div
            role="status"
            className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-2.5 text-xs sm:text-sm text-sky-700 dark:text-sky-300 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-500 dark:text-sky-400 shrink-0" />
              <span>{statusMessage}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {lastDeletedNote && (
                <button
                  type="button"
                  onClick={handleUndoDelete}
                  className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  元に戻す
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (toastTimerRef.current) {
                    clearTimeout(toastTimerRef.current);
                    toastTimerRef.current = null;
                  }
                  setStatusMessage(null);
                  setLastDeletedNote(null);
                }}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 cursor-pointer"
              >
                閉じる
              </button>
            </div>
          </div>
        )}

        {/* Section 1: Quick Capture Area (with Web Speech API voice input) */}
        <QuickCaptureBar
          onAddNote={handleAddNote}
          inputRef={quickInputRef}
          isAiClassifying={isAiClassifying}
        />

        {!isHydrated ? (
          /* Loading Skeleton while hydrating LocalStorage to prevent Flash of Default Data */
          <div className="space-y-8" aria-busy="true" aria-label="データ読み込み中">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-20 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 animate-pulse"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 h-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 animate-pulse" />
              <div className="lg:col-span-5 h-96 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 animate-pulse" />
            </div>
          </div>
        ) : (
          <>
            {/* Section 2: Analytics Dashboard (Category Breakdown & Monthly Trend Charts) */}
            <div id="dashboard-section" className="scroll-mt-28 md:scroll-mt-20">
              <AnalyticsDashboard
                notes={notes}
                selectedCategory={selectedCategory}
                selectedYearMonth={selectedYearMonth}
                onSelectCategory={setSelectedCategory}
                onSelectYearMonth={setSelectedYearMonth}
              />
            </div>

            {/* Section 3 & 4: Main 2-Column Workspace (Left: Filterable Records Timeline/Calendar, Right: AI Insights & Related News) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div id="records-section" className="lg:col-span-7 scroll-mt-28 md:scroll-mt-20">
                <RecordsTimelineAndCalendar
                  notes={notes}
                  viewMode={viewMode}
                  onViewModeChange={setViewMode}
                  selectedCategory={selectedCategory}
                  onSelectCategory={setSelectedCategory}
                  selectedYearMonth={selectedYearMonth}
                  onSelectYearMonth={setSelectedYearMonth}
                  searchQuery={searchQuery}
                  onSearchQueryChange={setSearchQuery}
                  onDeleteNote={handleDeleteNote}
                  onTogglePin={handleTogglePin}
                  onUpdateNote={handleUpdateNote}
                  onFocusQuickInput={focusQuickInput}
                />
              </div>

              <div id="insights-section" className="lg:col-span-5 scroll-mt-28 md:scroll-mt-20">
                <AIInsightsAndNewsPanel
                  notes={notes}
                  insights={insights}
                  news={news}
                  groundingLinks={groundingLinks}
                  groundedSummaryText={groundedSummaryText}
                  activeQueryTopic={activeQueryTopic}
                  isRefreshingInsights={isRefreshingInsights}
                  insightsError={insightsError}
                  hasFetchedLiveAI={hasFetchedLiveAI}
                  onRefreshInsights={(topic) => handleRefreshInsights(topic)}
                  onSelectTopicFilter={(topic) => setSearchQuery(topic)}
                  onOpenApiKeySettings={openApiKeyModal}
                />
              </div>
            </div>
          </>
        )}
      </main>

      {/* Mobile Floating Quick Capture Trigger (Compact, well within 15% mobile sticky cap) */}
      <div className="md:hidden fixed bottom-4 right-4 z-30">
        <button
          type="button"
          onClick={focusQuickInput}
          className="px-4 py-2.5 rounded-full bg-sky-500 text-slate-950 font-semibold text-xs shadow-lg flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>1秒メモ入力</span>
        </button>
      </div>

      {/* Gemini API Key Settings Modal */}
      {isApiKeyModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-key-modal-title"
          onClick={() => setIsApiKeyModalOpen(false)}
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-sky-500 dark:text-sky-400" />
                <h2
                  id="api-key-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100"
                >
                  Gemini APIキー設定
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsApiKeyModalOpen(false)}
                aria-label="閉じる"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs">
              {customApiKey ? (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  この端末にAPIキーが保存されています
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  未設定（サーバー側の環境変数を使用します）
                </span>
              )}
            </div>

            <form onSubmit={handleSaveApiKey} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="gemini-api-key-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Gemini APIキー
                </label>
                <div className="relative">
                  <input
                    id="gemini-api-key-input"
                    type={showApiKeyText ? 'text' : 'password'}
                    value={apiKeyDraft}
                    onChange={(e) => setApiKeyDraft(e.target.value)}
                    placeholder="Gemini APIキーを入力..."
                    autoComplete="off"
                    spellCheck={false}
                    className="w-full pr-10 pl-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-base sm:text-sm font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-sky-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKeyText((v) => !v)}
                    aria-label={showApiKeyText ? 'キーを隠す' : 'キーを表示'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showApiKeyText ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                入力したキーはこのブラウザの <code className="font-mono">localStorage</code> のみに保存され、JSONエクスポートには含まれません。AI分析・自動分類リクエスト時にのみAPIへ送信されます。
              </p>

              <div className="flex items-center justify-between gap-2 pt-1">
                <div>
                  {customApiKey && (
                    <button
                      type="button"
                      onClick={handleClearApiKey}
                      className="px-3 py-2 rounded-lg text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      削除
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsApiKeyModalOpen(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-semibold text-slate-950 cursor-pointer"
                  >
                    保存
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
