"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  CircularProgress,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Radio,
  Select,
  Stack,
  Step,
  StepLabel,
  Stepper,
  Switch,
  TextField,
  Typography,
} from "@mui/material";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import DownloadIcon from "@mui/icons-material/Download";
import BookmarkAddIcon from "@mui/icons-material/BookmarkAdd";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import { API_ENDPOINTS, getApiUrl } from "../config/api";
import { ExamWorkspaceState, useWorkspace } from "../context/WorkspaceContext";

const STEPS = [
  "1. Nhập Library (.tar.gz)",
  "2. Cấu hình đề thi & chọn câu hỏi",
  "3. Xem trước & Xuất (.tar.gz)",
];

interface LibraryQuestion {
  block_id: string;
  display_name: string;
  tags: string[];
  question_type: string;
  question_text: string;
}

interface ParsedLibrarySummary {
  library_session_id: string;
  filename: string;
  org: string;
  library: string;
  library_id: string;
  display_name: string;
  total_questions: number;
  tag_counts: Record<string, number>;
  questions: LibraryQuestion[];
}

interface ManualQuestionSelection {
  block_id: string;
  max_attempts: string;
  weight: string;
}

interface ManualBlock {
  id: string;
  type: "manual_select_question";
  hide_display_name: boolean;
  shuffle_questions: boolean;
  filter_tags: string[];
  search_text: string;
  questions: ManualQuestionSelection[];
}

interface RandomRule {
  tags: string[];
  count: number;
}

interface RandomBlock {
  id: string;
  type: "random_xblock_v2";
  mode: "by_tags" | "all";
  rules: RandomRule[];
  max_count: number;
}

type ExamBlock = ManualBlock | RandomBlock;

interface ExamUnit {
  id: string;
  title: string;
  visible_to_staff_only: boolean;
  blocks: ExamBlock[];
}

interface SavedAssessmentSummary {
  assessment_id: string;
  title: string;
  format: string;
  graded: boolean;
  is_time_limited: boolean;
  default_time_limit_minutes: number;
  total_units: number;
  total_blocks: number;
  total_questions_snapshot: number;
  library_display_name: string;
  created_at: string;
}

function filterQuestionsAnd(questions: LibraryQuestion[], requiredTags: string[]): LibraryQuestion[] {
  if (!requiredTags.length) return questions;
  return questions.filter((q) => requiredTags.every((t) => q.tags.includes(t)));
}

function uid(): string {
  return `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export default function ExamGeneratorTool() {
  const { examState, setExamState, resetExamState } = useWorkspace();

  const updateExamField = <K extends keyof ExamWorkspaceState>(
    key: K,
    valOrUpdater: ExamWorkspaceState[K] | ((prev: ExamWorkspaceState[K]) => ExamWorkspaceState[K])
  ) => {
    setExamState((prev) => ({
      ...prev,
      [key]:
        typeof valOrUpdater === "function"
          ? (valOrUpdater as (p: ExamWorkspaceState[K]) => ExamWorkspaceState[K])(prev[key])
          : valOrUpdater,
    }));
  };

  const activeStep = examState.activeStep;
  const setActiveStep = (v: number | ((p: number) => number)) => updateExamField("activeStep", v);

  // Step 1: Libraries
  const libraries = examState.libraries as ParsedLibrarySummary[];
  const setLibraries = (v: ParsedLibrarySummary[] | ((p: ParsedLibrarySummary[]) => ParsedLibrarySummary[])) =>
    updateExamField("libraries", v);
  const selectedLibraryId = examState.selectedLibraryId;
  const setSelectedLibraryId = (v: string) => updateExamField("selectedLibraryId", v);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Step 2: Exam settings
  const examName = examState.examName;
  const setExamName = (v: string | ((p: string) => string)) => updateExamField("examName", v);
  const chapterName = examState.chapterName;
  const setChapterName = (v: string | ((p: string) => string)) => updateExamField("chapterName", v);
  const chapterHidden = examState.chapterHidden;
  const setChapterHidden = (v: boolean) => updateExamField("chapterHidden", v);
  const org = examState.org;
  const setOrg = (v: string) => updateExamField("org", v);
  const courseCode = examState.courseCode;
  const setCourseCode = (v: string) => updateExamField("courseCode", v);
  const run = examState.run;
  const setRun = (v: string) => updateExamField("run", v);

  const graded = examState.graded;
  const setGraded = (v: boolean) => updateExamField("graded", v);
  const examFormat = examState.examFormat;
  const setExamFormat = (v: string) => updateExamField("examFormat", v);
  const startVn = examState.startVn;
  const setStartVn = (v: string) => updateExamField("startVn", v);
  const dueVn = examState.dueVn;
  const setDueVn = (v: string) => updateExamField("dueVn", v);
  const hideAfterDue = examState.hideAfterDue;
  const setHideAfterDue = (v: boolean) => updateExamField("hideAfterDue", v);

  const isTimeLimited = examState.isTimeLimited;
  const setIsTimeLimited = (v: boolean) => updateExamField("isTimeLimited", v);
  const timeLimitMinutes = examState.timeLimitMinutes;
  const setTimeLimitMinutes = (v: number | ((p: number) => number)) => updateExamField("timeLimitMinutes", v);
  const isLockedSession = examState.isLockedSession;
  const setIsLockedSession = (v: boolean) => updateExamField("isLockedSession", v);
  const lockedDelayTime = examState.lockedDelayTime;
  const setLockedDelayTime = (v: number) => updateExamField("lockedDelayTime", v);

  const enableQuizNav = examState.enableQuizNav;
  const setEnableQuizNav = (v: boolean) => updateExamField("enableQuizNav", v);
  const enableExamResult = examState.enableExamResult;
  const setEnableExamResult = (v: boolean) => updateExamField("enableExamResult", v);
  const publishOnImport = examState.publishOnImport;
  const setPublishOnImport = (v: boolean) => updateExamField("publishOnImport", v);

  const units = examState.units as ExamUnit[];
  const setUnits = (v: ExamUnit[] | ((p: ExamUnit[]) => ExamUnit[])) => updateExamField("units", v);

  // Step 3: Export & Save draft
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const tarFileUrl = examState.tarFileUrl;
  const setTarFileUrl = (v: string | null) => updateExamField("tarFileUrl", v);
  const [savingDraft, setSavingDraft] = useState(false);
  const savedDraftSuccess = examState.savedDraftSuccess;
  const setSavedDraftSuccess = (v: { message: string; snapshot: Record<string, unknown> } | null) =>
    updateExamField("savedDraftSuccess", v);
  const [savedAssessments, setSavedAssessments] = useState<SavedAssessmentSummary[]>([]);

  const fetchSavedAssessments = async () => {
    try {
      const res = await fetch(getApiUrl(API_ENDPOINTS.EXAM_ASSESSMENTS));
      const data = await res.json();
      if (data.success && Array.isArray(data.assessments)) {
        setSavedAssessments(data.assessments);
      }
    } catch {
      // Ignore silent background load failure
    }
  };

  useEffect(() => {
    fetchSavedAssessments();
  }, []);

  const selectedLibrary = useMemo(
    () => libraries.find((l) => l.library_session_id === selectedLibraryId) || null,
    [libraries, selectedLibraryId]
  );

  const availableTags = useMemo(
    () => (selectedLibrary ? Object.keys(selectedLibrary.tag_counts) : []),
    [selectedLibrary]
  );

  const handleUploadLibraries = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      Array.from(fileList).forEach((file) => formData.append("files", file));

      const res = await fetch(getApiUrl(API_ENDPOINTS.EXAM_PARSE_LIBRARIES), {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!data.success) {
        setUploadError(data.message || "Không thể đọc file Library.");
        return;
      }
      const parsed: ParsedLibrarySummary[] = data.libraries || [];
      setLibraries((prev) => [...prev, ...parsed]);
      if (!selectedLibraryId && parsed.length > 0) {
        setSelectedLibraryId(parsed[0].library_session_id);
        setOrg(parsed[0].org);
      }
      if (data.errors && data.errors.length > 0) {
        setUploadError(`Một số file lỗi: ${data.errors.join("; ")}`);
      }
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : "Lỗi kết nối backend.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleSelectLibrary = (sessionId: string) => {
    if (sessionId === selectedLibraryId) return;
    setSelectedLibraryId(sessionId);
    const lib = libraries.find((l) => l.library_session_id === sessionId);
    if (lib) setOrg(lib.org);
    // Reset unit blocks because each exam uses 1 single library
    setUnits((prev) => prev.map((u) => ({ ...u, blocks: [] })));
  };

  const addUnit = () => {
    setUnits((prev) => [
      ...prev,
      {
        id: uid(),
        title: `Phần ${prev.length + 1}`,
        visible_to_staff_only: false,
        blocks: [],
      },
    ]);
  };

  const removeUnit = (unitId: string) => {
    setUnits((prev) => prev.filter((u) => u.id !== unitId));
  };

  const updateUnit = (unitId: string, patch: Partial<ExamUnit>) => {
    setUnits((prev) => prev.map((u) => (u.id === unitId ? { ...u, ...patch } : u)));
  };

  const addBlockToUnit = (unitId: string, kind: "manual_select_question" | "random_xblock_v2") => {
    const newBlock: ExamBlock =
      kind === "manual_select_question"
        ? {
            id: uid(),
            type: "manual_select_question",
            hide_display_name: true,
            shuffle_questions: false,
            filter_tags: [],
            search_text: "",
            questions: [],
          }
        : {
            id: uid(),
            type: "random_xblock_v2",
            mode: "by_tags",
            rules: [{ tags: [], count: 1 }],
            max_count: 1,
          };

    setUnits((prev) =>
      prev.map((u) => (u.id === unitId ? { ...u, blocks: [...u.blocks, newBlock] } : u))
    );
  };

  const updateBlock = (unitId: string, blockId: string, updater: (b: ExamBlock) => ExamBlock) => {
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId
          ? { ...u, blocks: u.blocks.map((b) => (b.id === blockId ? updater(b) : b)) }
          : u
      )
    );
  };

  const removeBlock = (unitId: string, blockId: string) => {
    setUnits((prev) =>
      prev.map((u) =>
        u.id === unitId ? { ...u, blocks: u.blocks.filter((b) => b.id !== blockId) } : u
      )
    );
  };

  const toggleManualQuestion = (unitId: string, blockId: string, questionBlockId: string) => {
    updateBlock(unitId, blockId, (b) => {
      if (b.type !== "manual_select_question") return b;
      const exists = b.questions.some((q) => q.block_id === questionBlockId);
      const nextQuestions = exists
        ? b.questions.filter((q) => q.block_id !== questionBlockId)
        : [...b.questions, { block_id: questionBlockId, max_attempts: "", weight: "" }];
      return { ...b, questions: nextQuestions };
    });
  };

  const validateStep2 = (): string | null => {
    if (!selectedLibrary) return "Vui lòng chọn 1 Library.";
    if (!examName.trim()) return "Vui lòng nhập tên bài kiểm tra.";
    if (startVn && dueVn && startVn >= dueVn) {
      return "Thời điểm mở đề phải nhỏ hơn thời điểm đóng đề.";
    }
    if (isTimeLimited && timeLimitMinutes < 1) {
      return "Thời gian làm bài phải >= 1 phút.";
    }
    if (units.length === 0) return "Cần ít nhất 1 phần thi (Unit).";

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (!u.title.trim()) return `Phần ${i + 1}: chưa nhập tên Unit.`;
      if (u.blocks.length === 0) return `Phần "${u.title}" chưa có block câu hỏi nào.`;
      for (let j = 0; j < u.blocks.length; j++) {
        const b = u.blocks[j];
        if (b.type === "manual_select_question") {
          if (b.questions.length === 0) {
            return `Phần "${u.title}" (Block chọn thủ công #${j + 1}): chưa chọn câu hỏi nào.`;
          }
        } else {
          if (b.mode === "by_tags") {
            if (b.rules.length === 0) {
              return `Phần "${u.title}" (Block ngẫu nhiên #${j + 1}): cần ít nhất 1 rule tag.`;
            }
            for (const rule of b.rules) {
              if (rule.tags.length === 0) {
                return `Phần "${u.title}" (Block ngẫu nhiên #${j + 1}): có rule chưa chọn tag.`;
              }
              const avail = filterQuestionsAnd(selectedLibrary.questions, rule.tags).length;
              if (rule.count < 1 || rule.count > avail) {
                return `Phần "${u.title}": bộ tag [${rule.tags.join(" AND ")}] chỉ có ${avail} câu khả dụng, không thể lấy ${rule.count} câu.`;
              }
            }
          } else {
            if (b.max_count < 1 || b.max_count > selectedLibrary.total_questions) {
              return `Phần "${u.title}": số câu ngẫu nhiên toàn Library phải từ 1 đến ${selectedLibrary.total_questions}.`;
            }
          }
        }
      }
    }
    return null;
  };

  const buildExamPayload = () => {
    if (!selectedLibrary) return null;
    return {
      library_session_id: selectedLibrary.library_session_id,
      library_version: "",
      exam_name: examName.trim(),
      chapter_name: chapterName.trim() || "Bài kiểm tra",
      chapter_visible_to_staff_only: chapterHidden,
      org: org.trim() || "SoDiTEC",
      course: courseCode.trim() || "EXAM01",
      run: run.trim() || "2026",
      graded,
      format: examFormat,
      start: startVn || null,
      due: dueVn || null,
      hide_after_due: hideAfterDue,
      show_correctness: "never",
      is_time_limited: isTimeLimited,
      default_time_limit_minutes: isTimeLimited ? timeLimitMinutes : 0,
      is_locked_session: isLockedSession,
      locked_delay_time: isLockedSession ? lockedDelayTime : 0,
      enable_quiz_navigation: enableQuizNav,
      enable_exam_result: enableExamResult,
      publish_on_import: publishOnImport,
      units: units.map((u) => ({
        title: u.title.trim(),
        visible_to_staff_only: u.visible_to_staff_only,
        blocks: u.blocks.map((b) =>
          b.type === "manual_select_question"
            ? {
                type: "manual_select_question",
                hide_display_name: b.hide_display_name,
                shuffle_questions: b.shuffle_questions,
                questions: b.questions.map((q) => ({
                  block_id: q.block_id,
                  max_attempts: q.max_attempts ? parseInt(q.max_attempts, 10) : null,
                  weight: q.weight ? parseFloat(q.weight) : null,
                })),
              }
            : b.mode === "by_tags"
            ? {
                type: "random_xblock_v2",
                rules: b.rules.map((r) => ({ tags: r.tags, count: r.count })),
              }
            : {
                type: "random_xblock_v2",
                rules: [],
                max_count: b.max_count,
              }
        ),
      })),
    };
  };

  const applyPreset = (preset: "homework" | "final_exam") => {
    if (preset === "homework") {
      setExamName((prev) => (prev === "Đề thi giữa kỳ" || prev === "Kiểm tra cuối khóa" ? "Homework Chương 1" : prev));
      setGraded(true);
      setExamFormat("Homework");
      setIsTimeLimited(false);
      setIsLockedSession(false);
      setHideAfterDue(false);
      setEnableQuizNav(true);
      setEnableExamResult(false);
    } else {
      setExamName((prev) => (prev === "Đề thi giữa kỳ" || prev.startsWith("Homework") ? "Kiểm tra cuối khóa" : prev));
      setChapterName("Kiểm tra cuối khóa");
      setGraded(true);
      setExamFormat("Final Exam");
      setIsTimeLimited(true);
      setTimeLimitMinutes((prev) => (prev > 0 ? prev : 60));
      setHideAfterDue(true);
      setEnableQuizNav(true);
    }
  };

  const handleDownloadSnapshotJson = (snapshot: Record<string, unknown>, fileBaseName?: string) => {
    const rawName = (fileBaseName || (snapshot.title as string) || "assessment")
      .replace(/[^a-zA-Z0-9-_\u00C0-\u024F\s]/g, "")
      .trim()
      .replace(/\s+/g, "_");
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${rawName || "assessment"}.hw.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveAssessment = async () => {
    const err = validateStep2();
    if (err) {
      setExportError(err);
      return;
    }
    const payload = buildExamPayload();
    if (!payload) return;

    setSavingDraft(true);
    setExportError(null);
    setSavedDraftSuccess(null);
    try {
      const res = await fetch(getApiUrl(API_ENDPOINTS.EXAM_ASSESSMENTS), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        setExportError(data.message || "Lưu tạm thất bại.");
        return;
      }
      setSavedDraftSuccess({
        message: data.message || "Đã lưu tạm bài tập/đề thi.",
        snapshot: data.snapshot,
      });
      await fetchSavedAssessments();
    } catch (e: unknown) {
      setExportError(e instanceof Error ? e.message : "Lỗi kết nối khi lưu tạm.");
    } finally {
      setSavingDraft(false);
    }
  };

  const handleDeleteSavedAssessment = async (assessmentId: string) => {
    try {
      const res = await fetch(getApiUrl(`${API_ENDPOINTS.EXAM_ASSESSMENTS}/${assessmentId}`), {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.success) {
        setSavedAssessments((prev) => prev.filter((a) => a.assessment_id !== assessmentId));
      }
    } catch {
      // ignore
    }
  };

  const handleExportExam = async () => {
    const err = validateStep2();
    if (err) {
      setExportError(err);
      return;
    }
    const payload = buildExamPayload();
    if (!payload) return;

    setExporting(true);
    setExportError(null);
    setTarFileUrl(null);
    try {
      const res = await fetch(getApiUrl(API_ENDPOINTS.EXAM_EXPORT), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.success) {
        setExportError(data.message || "Xuất đề thi thất bại.");
        return;
      }
      setTarFileUrl(getApiUrl(data.tar_file));
    } catch (e: unknown) {
      setExportError(e instanceof Error ? e.message : "Lỗi kết nối khi xuất đề thi.");
    } finally {
      setExporting(false);
    }
  };

  const handleResetExamForm = () => {
    resetExamState();
    setUploadError(null);
    setExportError(null);
  };

  return (
    <Box sx={{ p: 3, maxWidth: 1100, mx: "auto" }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ xs: "flex-start", sm: "center" }} spacing={1.5} sx={{ mb: 1 }}>
        <Typography variant="h4" fontWeight={700}>
          Tạo Đề Thi / Bài Kiểm Tra Open edX (OLX)
        </Typography>
        <Button
          size="small"
          variant="outlined"
          color="inherit"
          startIcon={<RestartAltIcon />}
          onClick={handleResetExamForm}
        >
          Đặt lại / Tạo mới
        </Button>
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Nhập gói Library (.tar.gz), cấu hình thiết lập đề thi, chọn câu hỏi thủ công hoặc bốc ngẫu nhiên theo tag (logic AND) và xuất gói .tar.gz chuẩn Studio.
      </Typography>

      <Stepper activeStep={activeStep} sx={{ mb: 4 }}>
        {STEPS.map((label) => (
          <Step key={label}>
            <StepLabel>{label}</StepLabel>
          </Step>
        ))}
      </Stepper>

      {/* STEP 1: UPLOAD LIBRARIES */}
      {activeStep === 0 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Bước 1: Tải lên gói Library (.tar.gz)
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Có thể tải lên nhiều file Library để xem trước, nhưng mỗi đề thi chỉ chọn <strong>1 Library duy nhất</strong> làm nguồn câu hỏi.
          </Typography>

          <Button
            variant="contained"
            component="label"
            startIcon={uploading ? <CircularProgress size={18} color="inherit" /> : <UploadFileIcon />}
            disabled={uploading}
          >
            {uploading ? "Đang đọc Library..." : "Chọn file Library (.tar.gz)"}
            <input type="file" hidden multiple accept=".tar.gz,.gz" onChange={handleUploadLibraries} />
          </Button>

          {uploadError && (
            <Alert severity="error" sx={{ mt: 2 }}>
              {uploadError}
            </Alert>
          )}

          {libraries.length > 0 && (
            <Stack spacing={2} sx={{ mt: 3 }}>
              <Typography variant="subtitle1" fontWeight={600}>
                Chọn 1 Library cho bài kiểm tra:
              </Typography>
              {libraries.map((lib) => {
                const isSelected = lib.library_session_id === selectedLibraryId;
                return (
                  <Card
                    key={lib.library_session_id}
                    variant="outlined"
                    onClick={() => handleSelectLibrary(lib.library_session_id)}
                    sx={{
                      cursor: "pointer",
                      borderColor: isSelected ? "primary.main" : "divider",
                      borderWidth: isSelected ? 2 : 1,
                    }}
                  >
                    <CardContent>
                      <Stack direction="row" alignItems="center" spacing={1}>
                        <Radio checked={isSelected} />
                        <Box sx={{ flex: 1 }}>
                          <Typography fontWeight={600}>
                            {lib.display_name} ({lib.library_id})
                          </Typography>
                          <Typography variant="body2" color="text.secondary">
                            File: {lib.filename} — Tổng số câu hỏi: {lib.total_questions}
                          </Typography>
                        </Box>
                      </Stack>
                      <Stack direction="row" flexWrap="wrap" gap={0.8} sx={{ mt: 1.5, pl: 5 }}>
                        {Object.entries(lib.tag_counts).map(([tag, cnt]) => (
                          <Chip key={tag} size="small" label={`${tag} (${cnt})`} />
                        ))}
                      </Stack>
                    </CardContent>
                  </Card>
                );
              })}
            </Stack>
          )}

          <Box sx={{ mt: 3, display: "flex", justifyContent: "flex-end" }}>
            <Button
              variant="contained"
              disabled={!selectedLibrary}
              onClick={() => setActiveStep(1)}
            >
              Tiếp tục cấu hình đề thi
            </Button>
          </Box>

          {savedAssessments.length > 0 && (
            <Box sx={{ mt: 4 }}>
              <Divider sx={{ mb: 2 }} />
              <Typography variant="subtitle1" fontWeight={600} gutterBottom>
                Kho bài tập / đề thi đang lưu tạm cho Khóa học ({savedAssessments.length})
              </Typography>
              <Stack spacing={1}>
                {savedAssessments.map((item) => (
                  <Paper
                    key={item.assessment_id}
                    variant="outlined"
                    sx={{ p: 1.5, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}
                  >
                    <Box>
                      <Typography variant="body2" fontWeight={600}>
                        {item.title}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {item.format} • {item.is_time_limited ? `${item.default_time_limit_minutes} phút` : "Không tính giờ"} • {item.total_units} phần ({item.total_questions_snapshot} câu dự phòng)
                      </Typography>
                    </Box>
                    <IconButton
                      size="small"
                      color="error"
                      onClick={() => handleDeleteSavedAssessment(item.assessment_id)}
                      title="Xóa khỏi danh sách lưu tạm"
                    >
                      <DeleteIcon fontSize="small" />
                    </IconButton>
                  </Paper>
                ))}
              </Stack>
            </Box>
          )}
        </Paper>
      )}

      {/* STEP 2: CONFIGURE EXAM & UNITS */}
      {activeStep === 1 && selectedLibrary && (
        <Stack spacing={3}>
          <Paper sx={{ p: 3 }}>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", sm: "center" }}
              spacing={1.5}
              sx={{ mb: 2 }}
            >
              <Typography variant="h6">
                Thiết lập bài kiểm tra / Homework
              </Typography>
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant={examFormat === "Homework" && !isTimeLimited ? "contained" : "outlined"}
                  onClick={() => applyPreset("homework")}
                >
                  Mẫu nhanh: Homework (Không tính giờ)
                </Button>
                <Button
                  size="small"
                  variant={examFormat === "Final Exam" && isTimeLimited ? "contained" : "outlined"}
                  onClick={() => applyPreset("final_exam")}
                >
                  Mẫu nhanh: Thi cuối khóa (Tính giờ)
                </Button>
              </Stack>
            </Stack>
            <Stack spacing={2}>
              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  label="Tên bài kiểm tra (Subsection)"
                  value={examName}
                  onChange={(e) => setExamName(e.target.value)}
                  fullWidth
                  required
                />
                <TextField
                  label="Tên Chương (Chapter)"
                  value={chapterName}
                  onChange={(e) => setChapterName(e.target.value)}
                  fullWidth
                />
              </Stack>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField label="Org" value={org} onChange={(e) => setOrg(e.target.value)} fullWidth />
                <TextField label="Mã môn (Course)" value={courseCode} onChange={(e) => setCourseCode(e.target.value)} fullWidth />
                <TextField label="Đợt (Run)" value={run} onChange={(e) => setRun(e.target.value)} fullWidth />
              </Stack>

              <Divider />

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems="center">
                <FormControlLabel
                  control={<Switch checked={graded} onChange={(e) => setGraded(e.target.checked)} />}
                  label="Tính điểm (Graded)"
                />
                {graded && (
                  <FormControl sx={{ minWidth: 220 }} size="small">
                    <InputLabel>Loại điểm (Grade as)</InputLabel>
                    <Select
                      value={examFormat}
                      label="Loại điểm (Grade as)"
                      onChange={(e) => setExamFormat(e.target.value)}
                    >
                      <MenuItem value="Midterm Exam">Midterm Exam</MenuItem>
                      <MenuItem value="Final Exam">Final Exam</MenuItem>
                      <MenuItem value="Homework">Homework</MenuItem>
                      <MenuItem value="Lab">Lab</MenuItem>
                    </Select>
                  </FormControl>
                )}
                <FormControlLabel
                  control={<Switch checked={hideAfterDue} onChange={(e) => setHideAfterDue(e.target.checked)} />}
                  label="Ẩn nội dung sau hạn (hide_after_due)"
                />
                <FormControlLabel
                  control={<Switch checked={chapterHidden} onChange={(e) => setChapterHidden(e.target.checked)} />}
                  label="Ẩn Chapter với học viên"
                />
              </Stack>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <TextField
                  label="Thời điểm mở đề (Giờ Việt Nam GMT+7)"
                  type="datetime-local"
                  value={startVn}
                  onChange={(e) => setStartVn(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  helperText="Nhập theo giờ Việt Nam (GMT+7); hệ thống tự quy đổi sang UTC (+00:00) khi xuất OLX."
                  fullWidth
                />
                <TextField
                  label="Thời điểm đóng đề (Giờ Việt Nam GMT+7)"
                  type="datetime-local"
                  value={dueVn}
                  onChange={(e) => setDueVn(e.target.value)}
                  InputLabelProps={{ shrink: true }}
                  helperText="Nhập theo giờ Việt Nam (GMT+7); hệ thống tự quy đổi sang UTC (+00:00) khi xuất OLX."
                  fullWidth
                />
              </Stack>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems="center">
                <FormControlLabel
                  control={<Switch checked={isTimeLimited} onChange={(e) => setIsTimeLimited(e.target.checked)} />}
                  label="Giới hạn thời gian (Timed Exam)"
                />
                {isTimeLimited && (
                  <TextField
                    label="Thời gian làm bài (phút)"
                    type="number"
                    size="small"
                    value={timeLimitMinutes}
                    onChange={(e) => setTimeLimitMinutes(Math.max(1, Number(e.target.value)))}
                    sx={{ width: 200 }}
                  />
                )}
                <FormControlLabel
                  control={<Switch checked={isLockedSession} onChange={(e) => setIsLockedSession(e.target.checked)} />}
                  label="Khóa phiên làm việc (Lock session)"
                />
                {isLockedSession && (
                  <TextField
                    label="Khóa sau khi bắt đầu (phút)"
                    type="number"
                    size="small"
                    value={lockedDelayTime}
                    onChange={(e) => setLockedDelayTime(Math.max(0, Number(e.target.value)))}
                    sx={{ width: 210 }}
                  />
                )}
              </Stack>

              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                <FormControlLabel
                  control={<Switch checked={enableQuizNav} onChange={(e) => setEnableQuizNav(e.target.checked)} />}
                  label="Gắn bảng chỉ mục Quiz Navigation (đầu Unit 1)"
                />
                <FormControlLabel
                  control={<Switch checked={enableExamResult} onChange={(e) => setEnableExamResult(e.target.checked)} />}
                  label="Tạo trang kết quả sơ bộ (Thống kê bài làm - exam_result)"
                />
              </Stack>

              <Box>
                <FormControlLabel
                  control={<Switch checked={publishOnImport} onChange={(e) => setPublishOnImport(e.target.checked)} />}
                  label="Tự động Publish ngay khi import vào Studio (tắt = Lưu nháp Draft)"
                />
                {!publishOnImport && (
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ pl: 4 }}>
                    Ở chế độ Lưu nháp (Draft), nên nhập đúng Org / Mã môn / Đợt của khóa học đích trên Studio để các Unit gắn đúng vào đề thi.
                  </Typography>
                )}
              </Box>
            </Stack>
          </Paper>

          {/* UNITS */}
          <Paper sx={{ p: 3 }}>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
              <Typography variant="h6">
                Các Phần thi (Units) — Nguồn: {selectedLibrary.display_name} ({selectedLibrary.total_questions} câu)
              </Typography>
              <Button variant="outlined" startIcon={<AddIcon />} onClick={addUnit}>
                Thêm Phần (Unit)
              </Button>
            </Stack>

            <Stack spacing={3}>
              {units.map((unit, uIdx) => (
                <Card key={unit.id} variant="outlined">
                  <CardContent>
                    <Stack direction={{ xs: "column", sm: "row" }} spacing={2} alignItems="center" sx={{ mb: 2 }}>
                      <TextField
                        label={`Tên Phần ${uIdx + 1} (Unit)`}
                        size="small"
                        value={unit.title}
                        onChange={(e) => updateUnit(unit.id, { title: e.target.value })}
                        sx={{ flex: 1 }}
                      />
                      <FormControlLabel
                        control={
                          <Switch
                            checked={unit.visible_to_staff_only}
                            onChange={(e) => updateUnit(unit.id, { visible_to_staff_only: e.target.checked })}
                          />
                        }
                        label="Ẩn Unit với học viên"
                      />
                      <IconButton color="error" onClick={() => removeUnit(unit.id)} disabled={units.length <= 1}>
                        <DeleteIcon />
                      </IconButton>
                    </Stack>

                    <Stack direction="row" spacing={1.5} sx={{ mb: 2 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon />}
                        onClick={() => addBlockToUnit(unit.id, "manual_select_question")}
                      >
                        + Chọn câu hỏi thủ công
                      </Button>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon />}
                        onClick={() => addBlockToUnit(unit.id, "random_xblock_v2")}
                      >
                        + Bốc ngẫu nhiên theo Tag
                      </Button>
                    </Stack>

                    <Stack spacing={2}>
                      {unit.blocks.map((block, bIdx) => (
                        <Paper key={block.id} variant="outlined" sx={{ p: 2, bgcolor: "#fafafa" }}>
                          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
                            <Typography fontWeight={600}>
                              {block.type === "manual_select_question"
                                ? `Block #${bIdx + 1}: Chọn câu hỏi thủ công (manual_select_question)`
                                : `Block #${bIdx + 1}: Bốc ngẫu nhiên (random_xblock_v2)`}
                            </Typography>
                            <IconButton size="small" color="error" onClick={() => removeBlock(unit.id, block.id)}>
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Stack>

                          {block.type === "manual_select_question" ? (
                            <Stack spacing={1.5}>
                              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                                <FormControlLabel
                                  control={
                                    <Switch
                                      checked={block.hide_display_name}
                                      onChange={(e) =>
                                        updateBlock(unit.id, block.id, (b) =>
                                          b.type === "manual_select_question"
                                            ? { ...b, hide_display_name: e.target.checked }
                                            : b
                                        )
                                      }
                                    />
                                  }
                                  label="Ẩn tên câu hỏi"
                                />
                                <FormControlLabel
                                  control={
                                    <Switch
                                      checked={block.shuffle_questions}
                                      onChange={(e) =>
                                        updateBlock(unit.id, block.id, (b) =>
                                          b.type === "manual_select_question"
                                            ? { ...b, shuffle_questions: e.target.checked }
                                            : b
                                        )
                                      }
                                    />
                                  }
                                  label="Xáo trộn thứ tự câu hỏi"
                                />
                              </Stack>

                              <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
                                <Autocomplete
                                  multiple
                                  size="small"
                                  options={availableTags}
                                  value={block.filter_tags}
                                  onChange={(_, val) =>
                                    updateBlock(unit.id, block.id, (b) =>
                                      b.type === "manual_select_question" ? { ...b, filter_tags: val } : b
                                    )
                                  }
                                  renderInput={(params) => (
                                    <TextField
                                      {...params}
                                      label="Lọc theo Tag (AND: phải chứa tất cả tag)"
                                      placeholder="Chọn tag..."
                                    />
                                  )}
                                  sx={{ flex: 1 }}
                                />
                                <TextField
                                  size="small"
                                  label="Tìm theo nội dung / tên câu"
                                  value={block.search_text}
                                  onChange={(e) =>
                                    updateBlock(unit.id, block.id, (b) =>
                                      b.type === "manual_select_question"
                                        ? { ...b, search_text: e.target.value }
                                        : b
                                    )
                                  }
                                  sx={{ flex: 1 }}
                                />
                              </Stack>

                              <Box sx={{ maxHeight: 260, overflowY: "auto", border: "1px solid #e0e0e0", borderRadius: 1, bgcolor: "#fff", p: 1 }}>
                                {filterQuestionsAnd(selectedLibrary.questions, block.filter_tags)
                                  .filter((q) => {
                                    const s = block.search_text.trim().toLowerCase();
                                    if (!s) return true;
                                    return (
                                      q.display_name.toLowerCase().includes(s) ||
                                      q.question_text.toLowerCase().includes(s)
                                    );
                                  })
                                  .map((q) => {
                                    const sel = block.questions.find((item) => item.block_id === q.block_id);
                                    return (
                                      <Stack
                                        key={q.block_id}
                                        direction={{ xs: "column", sm: "row" }}
                                        alignItems={{ sm: "center" }}
                                        spacing={1}
                                        sx={{ py: 0.75, borderBottom: "1px solid #f0f0f0" }}
                                      >
                                        <Checkbox
                                          size="small"
                                          checked={Boolean(sel)}
                                          onChange={() => toggleManualQuestion(unit.id, block.id, q.block_id)}
                                        />
                                        <Box sx={{ flex: 1 }}>
                                          <Typography variant="body2" fontWeight={600}>
                                            {q.display_name}{" "}
                                            <Typography component="span" variant="caption" color="text.secondary">
                                              [{q.question_type}]
                                            </Typography>
                                          </Typography>
                                          <Typography variant="caption" color="text.secondary" display="block">
                                            {q.question_text}
                                          </Typography>
                                          <Stack direction="row" flexWrap="wrap" gap={0.5} sx={{ mt: 0.3 }}>
                                            {q.tags.map((t) => (
                                              <Chip key={t} size="small" label={t} variant="outlined" />
                                            ))}
                                          </Stack>
                                        </Box>
                                        {sel && (
                                          <Stack direction="row" spacing={1}>
                                            <TextField
                                              size="small"
                                              label="Max attempts"
                                              type="number"
                                              value={sel.max_attempts}
                                              onChange={(e) =>
                                                updateBlock(unit.id, block.id, (b) =>
                                                  b.type === "manual_select_question"
                                                    ? {
                                                        ...b,
                                                        questions: b.questions.map((it) =>
                                                          it.block_id === q.block_id
                                                            ? { ...it, max_attempts: e.target.value }
                                                            : it
                                                        ),
                                                      }
                                                    : b
                                                )
                                              }
                                              sx={{ width: 110 }}
                                            />
                                            <TextField
                                              size="small"
                                              label="Weight"
                                              type="number"
                                              value={sel.weight}
                                              onChange={(e) =>
                                                updateBlock(unit.id, block.id, (b) =>
                                                  b.type === "manual_select_question"
                                                    ? {
                                                        ...b,
                                                        questions: b.questions.map((it) =>
                                                          it.block_id === q.block_id
                                                            ? { ...it, weight: e.target.value }
                                                            : it
                                                        ),
                                                      }
                                                    : b
                                                )
                                              }
                                              sx={{ width: 95 }}
                                            />
                                          </Stack>
                                        )}
                                      </Stack>
                                    );
                                  })}
                              </Box>
                              <Typography variant="caption" color="primary">
                                Đã chọn: {block.questions.length} câu hỏi
                              </Typography>
                            </Stack>
                          ) : (
                            <Stack spacing={1.5}>
                              <FormControl size="small" sx={{ maxWidth: 320 }}>
                                <InputLabel>Chế độ bốc ngẫu nhiên</InputLabel>
                                <Select
                                  value={block.mode}
                                  label="Chế độ bốc ngẫu nhiên"
                                  onChange={(e) =>
                                    updateBlock(unit.id, block.id, (b) =>
                                      b.type === "random_xblock_v2"
                                        ? { ...b, mode: e.target.value as "by_tags" | "all" }
                                        : b
                                    )
                                  }
                                >
                                  <MenuItem value="by_tags">Theo bộ Tag (AND) — chỉ copy câu thuộc tag</MenuItem>
                                  <MenuItem value="all">Toàn bộ Library (không tag)</MenuItem>
                                </Select>
                              </FormControl>

                              {block.mode === "by_tags" ? (
                                <Stack spacing={1}>
                                  {block.rules.map((rule, rIdx) => {
                                    const avail = rule.tags.length
                                      ? filterQuestionsAnd(selectedLibrary.questions, rule.tags).length
                                      : 0;
                                    return (
                                      <Stack key={rIdx} direction={{ xs: "column", sm: "row" }} spacing={1.5} alignItems="center">
                                        <Autocomplete
                                          multiple
                                          size="small"
                                          options={availableTags}
                                          value={rule.tags}
                                          onChange={(_, val) =>
                                            updateBlock(unit.id, block.id, (b) =>
                                              b.type === "random_xblock_v2"
                                                ? {
                                                    ...b,
                                                    rules: b.rules.map((rr, idx) =>
                                                      idx === rIdx ? { ...rr, tags: val } : rr
                                                    ),
                                                  }
                                                : b
                                            )
                                          }
                                          renderInput={(params) => (
                                            <TextField {...params} label={`Rule #${rIdx + 1}: Bộ Tag (AND)`} />
                                          )}
                                          sx={{ flex: 1 }}
                                        />
                                        <TextField
                                          size="small"
                                          type="number"
                                          label="Số câu"
                                          value={rule.count}
                                          onChange={(e) =>
                                            updateBlock(unit.id, block.id, (b) =>
                                              b.type === "random_xblock_v2"
                                                ? {
                                                    ...b,
                                                    rules: b.rules.map((rr, idx) =>
                                                      idx === rIdx
                                                        ? { ...rr, count: Math.max(1, Number(e.target.value)) }
                                                        : rr
                                                    ),
                                                  }
                                                : b
                                            )
                                          }
                                          error={rule.tags.length > 0 && rule.count > avail}
                                          helperText={
                                            rule.tags.length > 0 ? `Khả dụng (AND): ${avail} câu` : "Chọn ít nhất 1 tag"
                                          }
                                          sx={{ width: 170 }}
                                        />
                                        <IconButton
                                          size="small"
                                          color="error"
                                          disabled={block.rules.length <= 1}
                                          onClick={() =>
                                            updateBlock(unit.id, block.id, (b) =>
                                              b.type === "random_xblock_v2"
                                                ? { ...b, rules: b.rules.filter((_, idx) => idx !== rIdx) }
                                                : b
                                            )
                                          }
                                        >
                                          <DeleteIcon fontSize="small" />
                                        </IconButton>
                                      </Stack>
                                    );
                                  })}
                                  <Button
                                    size="small"
                                    startIcon={<AddIcon />}
                                    sx={{ alignSelf: "flex-start" }}
                                    onClick={() =>
                                      updateBlock(unit.id, block.id, (b) =>
                                        b.type === "random_xblock_v2"
                                          ? { ...b, rules: [...b.rules, { tags: [], count: 1 }] }
                                          : b
                                      )
                                    }
                                  >
                                    Thêm cặp Tag - Số lượng
                                  </Button>
                                </Stack>
                              ) : (
                                <TextField
                                  size="small"
                                  type="number"
                                  label={`Tổng số câu rút ngẫu nhiên (tối đa ${selectedLibrary.total_questions})`}
                                  value={block.max_count}
                                  onChange={(e) =>
                                    updateBlock(unit.id, block.id, (b) =>
                                      b.type === "random_xblock_v2"
                                        ? { ...b, max_count: Math.max(1, Number(e.target.value)) }
                                        : b
                                    )
                                  }
                                  sx={{ maxWidth: 320 }}
                                />
                              )}
                            </Stack>
                          )}
                        </Paper>
                      ))}
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          </Paper>

          {exportError && <Alert severity="error">{exportError}</Alert>}

          <Stack direction="row" justifyContent="space-between">
            <Button onClick={() => setActiveStep(0)}>Quay lại</Button>
            <Button
              variant="contained"
              onClick={() => {
                const err = validateStep2();
                if (err) {
                  setExportError(err);
                } else {
                  setExportError(null);
                  setActiveStep(2);
                }
              }}
            >
              Xem trước & Xuất
            </Button>
          </Stack>
        </Stack>
      )}

      {/* STEP 3: PREVIEW & EXPORT */}
      {activeStep === 2 && selectedLibrary && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" gutterBottom>
            Bước 3: Xác nhận & Xuất file .tar.gz
          </Typography>
          <Stack spacing={1} sx={{ mb: 3 }}>
            <Typography><strong>Đề thi:</strong> {examName} (Chương: {chapterName})</Typography>
            <Typography><strong>Library nguồn:</strong> {selectedLibrary.display_name} ({selectedLibrary.library_id})</Typography>
            <Typography><strong>Tính điểm:</strong> {graded ? `Có (${examFormat})` : "Không"}</Typography>
            <Typography><strong>Thời gian làm bài:</strong> {isTimeLimited ? `${timeLimitMinutes} phút` : "Không giới hạn"}</Typography>
            <Typography><strong>Mở / Đóng (GMT+7):</strong> {startVn || "Chưa đặt"} → {dueVn || "Chưa đặt"}</Typography>
            <Typography><strong>Quiz Navigation:</strong> {enableQuizNav ? "Có" : "Không"} | <strong>Trang kết quả sơ bộ:</strong> {enableExamResult ? "Có" : "Không"}</Typography>
            <Typography><strong>Trạng thái khi import:</strong> {publishOnImport ? "Tự động Publish luôn" : "Lưu nháp (Chưa Publish / Draft)"}</Typography>
            <Typography><strong>Số phần (Units):</strong> {units.length}</Typography>
          </Stack>

          {exportError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {exportError}
            </Alert>
          )}

          {savedDraftSuccess && (
            <Alert severity="success" sx={{ mb: 2 }}>
              <Typography fontWeight={600} gutterBottom>
                {savedDraftSuccess.message}
              </Typography>
              <Typography variant="body2" sx={{ mb: 1 }}>
                Bạn có thể sang mục <strong>Tạo khóa học</strong> để gắn bài này vào cuối Chương hoặc làm bài kiểm tra cuối khóa.
              </Typography>
              <Button
                size="small"
                variant="outlined"
                startIcon={<DownloadIcon />}
                onClick={() => handleDownloadSnapshotJson(savedDraftSuccess.snapshot, examName)}
              >
                Tải file cấu hình (.hw.json) dự phòng
              </Button>
            </Alert>
          )}

          {tarFileUrl && (
            <Alert severity="success" sx={{ mb: 2 }}>
              <Typography fontWeight={600} gutterBottom>
                Đã xuất file đề thi thành công!
              </Typography>
              <Button
                variant="contained"
                color="success"
                startIcon={<DownloadIcon />}
                href={tarFileUrl}
                sx={{ mt: 1, mb: 1.5 }}
              >
                Tải về gói đề thi (.tar.gz)
              </Button>
              <Typography variant="body2">
                • Khi import vào Studio daotao.ai, các block từ Library có thể hiện nút <em>Update now</em> nếu bạn muốn đồng bộ phiên bản mới nhất trên server.<br />
                {enableExamResult && (
                  <>• Vì OLX không lưu liên kết Prerequisite, sau khi import hãy vào setting của mục <strong>Thống kê bài làm</strong> trên Studio để chọn điều kiện tiên quyết là đề thi vừa tạo.</>
                )}
              </Typography>
            </Alert>
          )}

          <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1.5}>
            <Button onClick={() => setActiveStep(1)}>Quay lại chỉnh sửa</Button>
            <Stack direction={{ xs: "column", sm: "row" }} spacing={1.5}>
              <Button
                variant="outlined"
                color="primary"
                onClick={handleSaveAssessment}
                disabled={savingDraft || exporting}
                startIcon={savingDraft ? <CircularProgress size={18} color="inherit" /> : <BookmarkAddIcon />}
              >
                {savingDraft ? "Đang lưu tạm..." : "Lưu tạm để ghép Khóa học"}
              </Button>
              <Button
                variant="contained"
                onClick={handleExportExam}
                disabled={exporting || savingDraft}
                startIcon={exporting ? <CircularProgress size={18} color="inherit" /> : undefined}
              >
                {exporting ? "Đang xuất .tar.gz..." : "Xuất gói đề thi (.tar.gz)"}
              </Button>
            </Stack>
          </Stack>
        </Paper>
      )}
    </Box>
  );
}
