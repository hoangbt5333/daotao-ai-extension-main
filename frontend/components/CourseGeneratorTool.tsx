import React, { useEffect, useMemo, useState } from "react";
import { 
  Box, 
  Button, 
  Typography, 
  TextField, 
  CircularProgress, 
  Paper, 
  Stepper, 
  Step, 
  StepLabel, 
  Snackbar, 
  Alert,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Stack
} from "@mui/material";
import Table from "@mui/material/Table";
import TableHead from "@mui/material/TableHead";
import TableBody from "@mui/material/TableBody";
import TableRow from "@mui/material/TableRow";
import TableCell from "@mui/material/TableCell";
import EditableOutlineTree, { OutlineData, SavedAssessmentOption } from "./EditableOutlineTree";
import FolderIcon from '@mui/icons-material/Folder';
import UploadIcon from '@mui/icons-material/Upload';
import DownloadIcon from '@mui/icons-material/Download';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import AudioFileIcon from '@mui/icons-material/AudioFile';
import DescriptionIcon from '@mui/icons-material/Description';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import { getApiUrl, API_ENDPOINTS, API_CONFIG } from "../config/api";
import { mergeFiles, formatFileSize, getUnitsWithMissingFiles } from "../utils/fileHelpers";
import { CourseWorkspaceState, useWorkspace } from "../context/WorkspaceContext";

const steps = [
  "Nhập outline",
  "Chuyển đổi sang Open edX",
  "Đóng gói & Hướng dẫn Import"
];

export default function CourseGeneratorTool() {
  const { courseState, setCourseState, resetCourseState } = useWorkspace();

  const updateCourseField = <K extends keyof CourseWorkspaceState>(
    key: K,
    valOrUpdater: CourseWorkspaceState[K] | ((prev: CourseWorkspaceState[K]) => CourseWorkspaceState[K])
  ) => {
    setCourseState((prev) => ({
      ...prev,
      [key]:
        typeof valOrUpdater === "function"
          ? (valOrUpdater as (p: CourseWorkspaceState[K]) => CourseWorkspaceState[K])(prev[key])
          : valOrUpdater,
    }));
  };

  const activeStep = courseState.activeStep;
  const setActiveStep = (v: number | ((p: number) => number)) => updateCourseField("activeStep", v);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const outline = courseState.outline;
  const setOutline = (v: OutlineData | ((p: OutlineData) => OutlineData)) => updateCourseField("outline", v);
  const questions = courseState.questions;
  const setQuestions = (v: any[] | ((p: any[]) => any[])) => updateCourseField("questions", v);
  const tarFile = courseState.tarFile;
  const setTarFile = (v: string | null) => updateCourseField("tarFile", v);
  const conversionLog = courseState.conversionLog;
  const setConversionLog = (v: string) => updateCourseField("conversionLog", v);
  const [packagingLog, setPackagingLog] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [snackbar, setSnackbar] = useState<{open: boolean, message: string, severity: 'success'|'error'|'info'|'warning'}>({open: false, message: '', severity: 'success'});
  const exportFilename = courseState.exportFilename;
  const setExportFilename = (v: string) => updateCourseField("exportFilename", v);
  const pdfFiles = courseState.pdfFiles;
  const setPdfFiles = (v: File[] | ((p: File[]) => File[])) => updateCourseField("pdfFiles", v);
  const mappingStatus = courseState.mappingStatus;
  const setMappingStatus = (v: string) => updateCourseField("mappingStatus", v);
  const [pastedText, setPastedText] = useState("");
  const [customPrompt, setCustomPrompt] = useState("");
  const excelFile = courseState.excelFile;
  const setExcelFile = (v: File | null) => updateCourseField("excelFile", v);
  const excelRows = courseState.excelRows;
  const setExcelRows = (v: any[]) => updateCourseField("excelRows", v);
  const excelWarnings = courseState.excelWarnings;
  const setExcelWarnings = (v: string[]) => updateCourseField("excelWarnings", v);
  const excelOutlinePreview = courseState.excelOutlinePreview;
  const setExcelOutlinePreview = (v: OutlineData | null) => updateCourseField("excelOutlinePreview", v);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const mappedFileNames = courseState.mappedFileNames;
  const setMappedFileNames = (v: string[] | ((p: string[]) => string[])) => updateCourseField("mappedFileNames", v);
  const unmatchedFiles = courseState.unmatchedFiles;
  const setUnmatchedFiles = (v: string[] | ((p: string[]) => string[])) => updateCourseField("unmatchedFiles", v);
  const [savedAssessments, setSavedAssessments] = useState<SavedAssessmentOption[]>([]);
  const courseOrg = courseState.courseOrg;
  const setCourseOrg = (v: string) => updateCourseField("courseOrg", v);
  const courseCode = courseState.courseCode;
  const setCourseCode = (v: string) => updateCourseField("courseCode", v);
  const courseRun = courseState.courseRun;
  const setCourseRun = (v: string) => updateCourseField("courseRun", v);
  const gradingWeights = courseState.gradingWeights;
  const setGradingWeights = (v: Record<string, number> | ((p: Record<string, number>) => Record<string, number>)) =>
    updateCourseField("gradingWeights", v);

  const fetchSavedAssessments = async () => {
    try {
      const res = await fetch(getApiUrl(API_ENDPOINTS.EXAM_ASSESSMENTS));
      const data = await res.json();
      if (data.success && Array.isArray(data.assessments)) {
        setSavedAssessments(data.assessments);
      }
    } catch {
      // ignore silent fetch failure
    }
  };

  useEffect(() => {
    fetchSavedAssessments();
  }, []);

  const assessmentFormatCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const ch of outline.outline || []) {
      for (const sub of ch.subsections || []) {
        const isAssm = sub.kind === 'assessment' || Boolean(sub.assessment_id) || Boolean(sub.assessment_data);
        if (!isAssm) continue;
        const fmt = (sub.assessment_format || 'Homework').trim();
        counts[fmt] = (counts[fmt] || 0) + 1;
      }
    }
    return counts;
  }, [outline]);

  const effectiveGradingWeights = useMemo(() => {
    const formats = Object.keys(assessmentFormatCounts);
    if (formats.length === 0) return {};
    const result: Record<string, number> = {};
    const hasCustomAll = formats.every((f) => typeof gradingWeights[f] === 'number' && gradingWeights[f] > 0);
    if (hasCustomAll) {
      formats.forEach((f) => {
        result[f] = gradingWeights[f];
      });
      return result;
    }
    if (formats.length === 2 && formats.includes('Homework') && formats.includes('Final Exam')) {
      result['Homework'] = gradingWeights['Homework'] ?? 40;
      result['Final Exam'] = gradingWeights['Final Exam'] ?? 60;
      return result;
    }
    const base = Math.floor(100 / formats.length);
    let used = 0;
    formats.forEach((f, idx) => {
      if (idx === formats.length - 1) {
        result[f] = gradingWeights[f] ?? (100 - used);
      } else {
        const val = gradingWeights[f] ?? base;
        result[f] = val;
        used += val;
      }
    });
    return result;
  }, [assessmentFormatCounts, gradingWeights]);

  const getFileIcon = (fileName: string) => {
    const lower = fileName.toLowerCase();
    if (lower.endsWith('.pdf')) {
      return <PictureAsPdfIcon sx={{ color: '#d32f2f' }} fontSize="small" />;
    }
    if (lower.endsWith('.mp3') || lower.endsWith('.wav') || lower.endsWith('.ogg')) {
      return <AudioFileIcon sx={{ color: '#ed6c02' }} fontSize="small" />;
    }
    if (lower.endsWith('.txt')) {
      return <DescriptionIcon sx={{ color: '#0288d1' }} fontSize="small" />;
    }
    return <InsertDriveFileIcon sx={{ color: 'text.secondary' }} fontSize="small" />;
  };

  const handleDeleteFile = (fileNameToRemove: string) => {
    setPdfFiles(prev => {
      const updated = prev.filter(f => f.name.toLowerCase() !== fileNameToRemove.toLowerCase());
      setMappingStatus(updated.length > 0 ? `Đã chọn ${updated.length} file (PDF/Audio/Quiz .txt)` : "");
      return updated;
    });
    setSnackbar({
      open: true,
      message: `Đã xóa file ${fileNameToRemove}`,
      severity: 'info'
    });
  };

  const handleConfirmClearAll = () => {
    setPdfFiles([]);
    setMappingStatus("");
    setMappedFileNames([]);
    setUnmatchedFiles([]);
    setConfirmClearAll(false);
    setSnackbar({
      open: true,
      message: "Đã xóa tất cả file",
      severity: 'info'
    });
  };

  const missingFileUnits = getUnitsWithMissingFiles(outline, pdfFiles);

  const renderMissingFilesAlert = () => {
    if (missingFileUnits.length === 0) return null;
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        <Typography variant="subtitle2" fontWeight={600} mb={0.5}>
          Cảnh báo: Có {missingFileUnits.length} unit đang tham chiếu file chưa có trong danh sách tải lên
        </Typography>
        <Typography variant="body2" sx={{ mb: 1 }}>
          Các file này chưa có trong danh sách file đính kèm. Bạn vẫn có thể tiếp tục xuất bài giảng, nhưng các tài nguyên bị thiếu sẽ không được đóng gói:
        </Typography>
        <Box sx={{ maxHeight: 120, overflowY: 'auto', pl: 1 }}>
          {missingFileUnits.map((u, idx) => (
            <Typography key={idx} variant="caption" display="block">
              • <b>{u.unitTitle}</b> ({u.chapterTitle} / {u.subsectionTitle}) — thiếu file: <code>{u.expectedFileName}</code>
            </Typography>
          ))}
        </Box>
      </Alert>
    );
  };

  const BACKEND = API_CONFIG.BACKEND_URL;

  // Download outline template Excel
  const handleDownloadTemplate = () => {
    const url = getApiUrl(API_ENDPOINTS.OUTLINE_TEMPLATE);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", "outline_template.xlsx");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Step 1: Import outline (Excel/CSV)
  const handleExcelPreview = async () => {
    if (!excelFile) {
      setSnackbar({open: true, message: "Vui lòng chọn file Excel .xlsx", severity: 'error'});
      return;
    }
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", excelFile);
      const res = await fetch(getApiUrl(API_ENDPOINTS.OUTLINE_IMPORT), { method: "POST", body: formData });
      const raw = await res.text();
      let data: any;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        console.error("Import response is not valid JSON:", raw);
        throw new Error("INVALID_JSON_RESPONSE");
      }
      if (res.ok && data.success) {
        setExcelRows(data.rows || []);
        setExcelWarnings(data.warnings || []);
        const out = data.outline?.outline ? data.outline : { outline: data.outline || [] };
        setExcelOutlinePreview(out);
        setSnackbar({open: true, message: "Đã tạo preview từ Excel", severity: 'success'});
      } else {
        setSnackbar({open: true, message: (data && data.message) || `Import Excel/CSV thất bại (HTTP ${res.status})`, severity: 'error'});
      }
    } catch (e) {
      setSnackbar({open: true, message: "Lỗi kết nối hoặc phản hồi không hợp lệ khi import Excel/CSV", severity: 'error'});
    }
    setLoading(false);
  };

  const applyExcelOutline = () => {
    if (excelOutlinePreview) {
      setOutline(excelOutlinePreview);
      setSnackbar({open: true, message: "Đã áp dụng outline từ Excel", severity: 'success'});
    }
  };
  // removed legacy text/LLM handlers

  // Handle folder upload for PDF, Audio, and Quiz text files
  const handleFolderUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    const assetFiles = files.filter(file => {
      const name = file.name.toLowerCase();
      return (
        name.endsWith('.pdf') ||
        name.endsWith('.mp3') ||
        name.endsWith('.txt') ||
        file.type === 'application/pdf' ||
        file.type.startsWith('audio/') ||
        file.type === 'text/plain'
      );
    });

    if (assetFiles.length === 0) {
      setSnackbar({
        open: true,
        message: "Không tìm thấy file hợp lệ (.pdf, .mp3, .txt)",
        severity: 'error'
      });
      event.target.value = '';
      return;
    }

    const { merged, replacedNames } = mergeFiles(pdfFiles, assetFiles);
    setPdfFiles(merged);
    setMappingStatus(`Đã chọn ${merged.length} file (PDF/Audio/Quiz .txt)`);

    if (replacedNames.length > 0) {
      setSnackbar({
        open: true,
        message: `Đã thay file ${replacedNames.join(', ')}`,
        severity: 'info'
      });
    }

    // Khi thêm file, chỉ khớp tự động các file MỚI (nếu đã có outline và đã từng mapping hoặc có file mới)
    if (outline && outline.outline.length > 0 && mappedFileNames.length > 0) {
      const newlyAddedFiles = assetFiles.filter(f => !mappedFileNames.includes(f.name.toLowerCase()));
      if (newlyAddedFiles.length > 0) {
        handleAutoMapPdfs(true, newlyAddedFiles);
      }
    }

    // Đặt lại input.value sau mỗi lần chọn để có thể chọn lại cùng file
    event.target.value = '';
  };

  // Auto-map PDF files to outline
  const handleAutoMapPdfs = async (incrementalMode: boolean = false, overrideFiles?: File[]) => {
    const filesToMap = overrideFiles || (incrementalMode 
      ? pdfFiles.filter(f => !mappedFileNames.includes(f.name.toLowerCase()))
      : pdfFiles);

    if (filesToMap.length === 0 || outline.outline.length === 0) {
      setSnackbar({
        open: true, 
        message: outline.outline.length === 0 
          ? "Vui lòng import outline trước!" 
          : "Không có file mới nào cần mapping!", 
        severity: 'info'
      });
      return;
    }

    setLoading(true);
    setMappingStatus(incrementalMode 
      ? `Đang phân tích và mapping ${filesToMap.length} file mới...` 
      : "Đang phân tích và mapping PDF files...");

    try {
      const formData = new FormData();
      filesToMap.forEach((file) => {
        formData.append(`files`, file);
      });
      formData.append("outline", JSON.stringify(outline));
      if (incrementalMode) {
        formData.append("incremental", "true");
      }

      console.log("Sending outline to backend, incremental:", incrementalMode, outline);

      const res = await fetch(getApiUrl(API_ENDPOINTS.MAPPING_PDFS), {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      
      console.log("Backend response:", data);
      
      if (data.success) {
        console.log("Mapped outline received:", data.mapped_outline);
        setOutline(data.mapped_outline);
        
        const returnedUnmatched: string[] = data.unmatched_files || [];
        setUnmatchedFiles(prev => Array.from(new Set([...prev, ...returnedUnmatched])));

        const newMapped = filesToMap
          .map(f => f.name.toLowerCase())
          .filter(name => !returnedUnmatched.some(u => u.toLowerCase() === name));

        setMappedFileNames(prev => Array.from(new Set([...prev, ...newMapped])));

        const countMsg = incrementalMode
          ? `Đã mapping ${data.mapped_count} file mới vào outline`
          : `Đã mapping thành công ${data.mapped_count} file PDF vào outline`;
        
        const unmatchedMsg = returnedUnmatched.length > 0
          ? `. Có ${returnedUnmatched.length} file chưa được gán.`
          : "";

        setMappingStatus(countMsg + unmatchedMsg);
        setSnackbar({
          open: true, 
          message: countMsg + unmatchedMsg, 
          severity: returnedUnmatched.length > 0 ? 'info' : 'success'
        });
      } else {
        setMappingStatus("Lỗi khi mapping PDF files");
        setSnackbar({open: true, message: "Mapping thất bại: " + data.message, severity: 'error'});
      }
    } catch (error) {
      console.error("Mapping error:", error);
      setMappingStatus("Lỗi kết nối khi mapping PDF files");
      setSnackbar({open: true, message: "Lỗi kết nối khi mapping!", severity: 'error'});
    }

    setLoading(false);
  };

  // Step 2: Conversion
  const handleConvert = async () => {
    if (!outline || outline.outline.length === 0) return;
    setLoading(true);
    setConversionLog("");
    setPackagingLog("");
    setTarFile(null);
    try {
      const formData = new FormData();
      // Gửi các file PDF đã chọn
      pdfFiles.forEach((file) => {
        formData.append("files", file);
      });
      formData.append("outline", JSON.stringify(outline));
      formData.append("questions", JSON.stringify(questions));

      const gradingPolicyMap: Record<string, number> = {};
      Object.entries(effectiveGradingWeights).forEach(([fmt, pct]) => {
        if (pct > 0) gradingPolicyMap[fmt] = Number((pct / 100).toFixed(4));
      });
      formData.append(
        "course_settings",
        JSON.stringify({
          org: courseOrg.trim() || "SoDiTEC",
          course: courseCode.trim() || "TDC01",
          run: courseRun.trim() || "2024-May",
          grading_policy: Object.keys(gradingPolicyMap).length > 0 ? gradingPolicyMap : undefined,
        })
      );

      const res = await fetch(getApiUrl(`${API_ENDPOINTS.EXPORT}?filename=${encodeURIComponent(exportFilename)}`), {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (data.success) {
        setTarFile(data.tar_file);
        setConversionLog("Đã tạo file XML và cấu trúc thư mục thành công.\n" + (data.tar_file ? `Đã sẵn sàng đóng gói: ${data.tar_file}` : ""));
        setActiveStep(2);
        setSnackbar({open: true, message: "Chuyển đổi thành công!", severity: 'success'});
      } else {
        setConversionLog("Lỗi khi chuyển đổi sang Open edX.");
        setSnackbar({open: true, message: "Chuyển đổi thất bại: " + data.message, severity: 'error'});
      }
    } catch (e) {
      setConversionLog("Lỗi khi chuyển đổi sang Open edX.");
      setSnackbar({open: true, message: "Chuyển đổi thất bại!", severity: 'error'});
    }
    setLoading(false);
  };

  // Step 3: Packaging (log hiển thị ở conversionLog, packagingLog)
  // (Ở đây file .tar.gz đã được tạo ở bước conversion, chỉ cần tải về và hướng dẫn)

  // Stepper navigation
  const handleNext = () => setActiveStep((prev) => prev + 1);
  const handleBack = () => setActiveStep((prev) => prev - 1);
  const handleReset = () => {
    resetCourseState();
    setFile(null);
    setText("");
    setPackagingLog("");
    setPastedText("");
    setCustomPrompt("");
  };

  return (
    <Box>
      <Typography variant="h5" fontWeight={700} mb={2}>Tạo khóa học từ tài liệu</Typography>
      <Stepper activeStep={activeStep} sx={{ mb: 3 }}>
        {steps.map((label) => (
          <Step key={label}>
            <StepLabel>{label}</StepLabel>
          </Step>
        ))}
      </Stepper>
      {activeStep === 0 && (
        <>
          <Paper sx={{ p: 2, mb: 3 }}>
            <Typography variant="h6" mb={2}>1. Import outline từ Excel/CSV</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={e => setExcelFile(e.target.files?.[0] || null)}
                style={{ marginRight: 12 }}
              />
              <Button variant="outlined" onClick={handleExcelPreview} disabled={loading || !excelFile}>
                Xem preview
              </Button>
              <Button
                variant="outlined"
                color="primary"
                startIcon={<DownloadIcon />}
                onClick={handleDownloadTemplate}
              >
                Tải file mẫu
              </Button>
            </Box>

            <Box sx={{ mt: 2 }}>
              <Alert severity="info">
                <Typography variant="subtitle2" fontWeight={700} mb={1}>Quy ước / Quy định định dạng Excel/CSV</Typography>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  <li>
                    <b>Header bắt buộc:</b> <code>Chapter</code>, <code>Lesson</code>, <code>Unit</code> (đúng chính tả, phân biệt hoa thường).
                  </li>
                  <li>
                    <b>Header tùy chọn:</b>
                    <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                      <li><code>Type</code>: Loại bài học (<code>audio</code>, <code>pdf</code>, <code>video</code>, <code>video_quiz</code>, <code>video_pdf</code>, <code>embed</code>, <code>link</code>, <code>text</code>).</li>
                      <li><code>Content</code>: Tên file (PDF/MP3), liên kết (YouTube/Video/GDrive/SharePoint), mã nhúng <code>&lt;iframe&gt;</code>, hoặc nội dung văn bản.</li>
                      <li><code>Slide</code>, <code>Youtube</code>: Cột truyền thống (vẫn hỗ trợ 100% để tương thích ngược với file mẫu cũ).</li>
                    </ul>
                  </li>
                  <li>
                    <b>Quy tắc xác định loại Unit:</b>
                    <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                      <li>
                        <b>Khi có cột Type:</b>
                        <ul style={{ margin: '2px 0', paddingLeft: 18 }}>
                          <li><code>Type = audio</code>: Bài giảng âm thanh. Cột <code>Content</code> (hoặc <code>Slide</code>) điền tên file MP3 (ví dụ: <code>bai1.mp3</code>). Tải file lên ở mục 2 bên dưới.</li>
                          <li><code>Type = pdf</code>: Bài giảng tài liệu. Cột <code>Content</code> (hoặc <code>Slide</code>) điền tên file PDF (ví dụ: <code>bai1.pdf</code>). Tải file lên ở mục 2 bên dưới.</li>
                          <li><code>Type = video</code>: Cột <code>Content</code> (hoặc <code>Youtube</code>) điền URL YouTube hoặc link video.</li>
                          <li><code>Type = video_quiz</code>: Video có câu hỏi dừng tương tác (invideoquiz_v2). Cột <code>Content</code> điền tên file câu hỏi <code>.txt</code> (ví dụ: <code>quiz_bai1.txt</code>) và cột <code>Youtube</code> điền URL YouTube (hoặc ngược lại). Tải file <code>.txt</code> lên ở mục 2 bên dưới.</li>
                          <li><code>Type = video_pdf</code>: Kết hợp xem video và slide PDF (khai báo link video và file slide tương ứng).</li>
                          <li><code>Type = embed</code> (hoặc <code>iframe</code>): Nhúng Google Drive, Docs, Sheets, Slides, Forms, SharePoint, OneDrive, Stream... Cột <code>Content</code> dán link chia sẻ hoặc mã <code>&lt;iframe&gt;</code> (hệ thống tự động chuyển đổi sang mã nhúng chuẩn và tối ưu kích thước: Google Drive 1200x640, SharePoint 900x640).</li>
                          <li><code>Type = link</code>: Đường link liên kết ngoài (website, báo chí, GitHub, cổng thông tin...). Cột <code>Content</code> dán URL liên kết ngoài. Người học sẽ mở trang trong tab mới an toàn.</li>
                          <li><code>Type = text</code>: Cột <code>Content</code> điền văn bản thông thường (hệ thống tự động ngắt đoạn thành thẻ &lt;p&gt;) hoặc mã HTML trực tiếp.</li>
                        </ul>
                      </li>
                      <li>
                        <b>Khi không có cột Type (tương thích ngược):</b>
                        <ul style={{ margin: '2px 0', paddingLeft: 18 }}>
                          <li>Có cả <i>Youtube</i> và <i>Slide</i> → tạo bài học <code>video_pdf</code>.</li>
                          <li>Chỉ <i>Youtube</i> → tạo bài học <code>video</code>.</li>
                          <li>Chỉ <i>Slide</i> → tạo bài học <code>pdf</code>.</li>
                          <li>Không có cả Youtube lẫn Slide nhưng có tên <i>Unit</i> → tạo bài học văn bản (<code>text</code>) trống để biên tập sau trên Studio.</li>
                        </ul>
                      </li>
                    </ul>
                  </li>
                  <li>
                    <b>Tải lên tài nguyên (Mục 2):</b> Các file PDF (<code>.pdf</code>), âm thanh (<code>.mp3</code>), hoặc file câu hỏi Quiz (<code>.txt</code>) có tên trong outline cần được chọn ở <i>Mục 2</i> để hệ thống tự động copy vào gói khóa học (<code>course/static/</code>) hoặc cấu hình bài tập video.
                  </li>
                  <li>
                    <b>Gộp unit:</b> Các dòng trùng bộ <i>Chapter + Lesson + Unit</i> sẽ được tự động hợp nhất vào 1 unit (ví dụ dòng 1 có YouTube, dòng 2 có Slide).
                  </li>
                  <li>
                    <b>Kế thừa &amp; giá trị mặc định:</b> <b>Chapter hoặc Lesson trống</b> sẽ tự động lấy theo Chapter / Lesson gần nhất bên trên trong cùng chương. Chỉ khi dòng đầu tiên của Chapter thiếu Lesson thì mới mặc định &quot;General&quot;.
                  </li>
                  <li>
                    <b>Định dạng file:</b>
                    <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                      <li><b>Excel (.xlsx):</b> Hỗ trợ ô merge (hệ thống tự lấy giá trị góc trên-trái). Khuyến nghị không merge để đảm bảo tính ổn định cao nhất.</li>
                      <li><b>CSV:</b> Lưu với mã hóa UTF-8 (khuyến nghị UTF-8 with BOM).</li>
                    </ul>
                  </li>
                </ul>
              </Alert>
            </Box>
            {excelWarnings.length > 0 && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                {excelWarnings.map((w, i) => <div key={i}>{w}</div>)}
              </Alert>
            )}
            {excelRows.length > 0 && (
              <Box sx={{ mt: 2, maxHeight: 260, overflow: 'auto' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Chapter</TableCell>
                      <TableCell>Lesson</TableCell>
                      <TableCell>Unit</TableCell>
                      <TableCell>Slide</TableCell>
                      <TableCell>Youtube</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {excelRows.map((r, idx) => (
                      <TableRow key={idx}>
                        <TableCell>{r.Chapter}</TableCell>
                        <TableCell>{r.Lesson}</TableCell>
                        <TableCell>{r.Unit}</TableCell>
                        <TableCell>{r.Slide}</TableCell>
                        <TableCell>{r.Youtube}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            )}
            {excelOutlinePreview && (
              <Box sx={{ mt: 2 }}>
                <EditableOutlineTree
                  outlineData={excelOutlinePreview}
                  onChange={setExcelOutlinePreview as any}
                  savedAssessments={savedAssessments}
                  onRefreshAssessments={fetchSavedAssessments}
                />
                <Button variant="contained" onClick={applyExcelOutline} sx={{ mt: 2 }}>
                  Dùng outline này
                </Button>
              </Box>
            )}
            {(!outline || outline.outline.length === 0) && !excelOutlinePreview && (
              <Box sx={{ mt: 2 }}>
                <Button
                  size="small"
                  variant="text"
                  onClick={() => setOutline({ outline: [{ title: "Chương 1", subsections: [] }] })}
                >
                  + Hoặc tạo khung khóa học thủ công (không dùng file Excel)
                </Button>
              </Box>
            )}
          </Paper>

          {/* Removed text/LLM upload flow; only Excel/CSV import remains */}

          <Paper sx={{ p: 2, mb: 3 }}>
            <Typography variant="h6" mb={2}>2. Upload folder PDF slides / Audio / Câu hỏi Quiz .txt (tùy chọn)</Typography>
            <Typography variant="body2" color="text.secondary" mb={2}>
              Upload folder hoặc chọn các file PDF slides, file audio MP3, hoặc file câu hỏi Quiz (.txt). Hệ thống sẽ tự động phân tích và đưa vào gói tài nguyên tương ứng.
            </Typography>
            <input
              type="file"
              multiple
              accept=".pdf,.mp3,.txt,audio/*,text/plain"
              onChange={handleFolderUpload}
              style={{ display: 'none' }}
              id="pdf-folder-upload"
            />
            {pdfFiles.length === 0 ? (
              <label htmlFor="pdf-folder-upload">
                <Button
                  variant="outlined"
                  component="span"
                  startIcon={<FolderIcon />}
                  sx={{ mr: 2 }}
                >
                  Chọn files PDF / Audio / Quiz .txt
                </Button>
              </label>
            ) : (
              <Box sx={{ mt: 2 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
                  <Typography variant="subtitle2" color="primary" fontWeight={600}>
                    {mappingStatus || `Đã chọn ${pdfFiles.length} file (PDF/Audio/Quiz .txt)`}
                  </Typography>
                  <Button
                    variant="text"
                    color="error"
                    size="small"
                    startIcon={<DeleteIcon />}
                    onClick={() => setConfirmClearAll(true)}
                    sx={{ textTransform: 'none' }}
                  >
                    Xóa tất cả
                  </Button>
                </Box>

                <Box sx={{ maxHeight: 260, overflowY: 'auto', pr: 0.5, mb: 2 }}>
                  {pdfFiles.map((file, index) => (
                    <Box
                      key={`${file.name}-${index}`}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        p: 1,
                        px: 1.5,
                        mb: 1,
                        border: '1px solid #e0e0e0',
                        borderRadius: 1,
                        bgcolor: 'background.paper',
                        '&:hover': {
                          bgcolor: 'action.hover'
                        }
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', minWidth: 0, mr: 1 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', mr: 1.5, flexShrink: 0 }}>
                          {getFileIcon(file.name)}
                        </Box>
                        <Typography
                          variant="body2"
                          sx={{
                            fontWeight: 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap'
                          }}
                          title={file.name}
                        >
                          {file.name}
                        </Typography>
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          sx={{ ml: 1.5, flexShrink: 0 }}
                        >
                          {formatFileSize(file.size)}
                        </Typography>
                      </Box>
                      <Tooltip title={`Xóa ${file.name}`}>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => handleDeleteFile(file.name)}
                          aria-label={`Xóa file ${file.name}`}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  ))}
                </Box>

                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <label htmlFor="pdf-folder-upload">
                    <Button
                      variant="outlined"
                      component="span"
                      startIcon={<AddIcon />}
                      size="small"
                      sx={{ textTransform: 'none' }}
                    >
                      Thêm file
                    </Button>
                  </label>
                </Box>
              </Box>
            )}

            <Dialog
              open={confirmClearAll}
              onClose={() => setConfirmClearAll(false)}
            >
              <DialogTitle>Xác nhận xóa tất cả file</DialogTitle>
              <DialogContent>
                <DialogContentText>
                  Bạn có chắc chắn muốn xóa toàn bộ {pdfFiles.length} file đã chọn?
                  Cây outline hiện tại sẽ không bị thay đổi, nhưng các unit có thể bị thiếu tài nguyên khi xuất bài giảng.
                </DialogContentText>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => setConfirmClearAll(false)}>Hủy</Button>
                <Button onClick={handleConfirmClearAll} color="error" variant="contained">
                  Xóa tất cả
                </Button>
              </DialogActions>
            </Dialog>
          </Paper>

          {loading && <CircularProgress sx={{ mb: 2 }} />}
          
          {/* Removed text-based outline section */}

          {outline && outline.outline.length > 0 && (
            <>
              <EditableOutlineTree
                outlineData={outline}
                onChange={setOutline}
                savedAssessments={savedAssessments}
                onRefreshAssessments={fetchSavedAssessments}
              />
              
              {pdfFiles.length > 0 && (
                <Paper sx={{ p: 2, mb: 3 }}>
                  <Typography variant="h6" mb={2}>3. Tự động mapping PDF slides</Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                    <Button 
                      onClick={() => handleAutoMapPdfs(mappedFileNames.length > 0)} 
                      variant="contained" 
                      disabled={loading}
                      startIcon={<UploadIcon />}
                    >
                      {mappedFileNames.length === 0 ? "Tự động mapping PDF vào outline" : "Khớp tự động file mới vào outline"}
                    </Button>
                    {mappedFileNames.length > 0 && (
                      <Button
                        onClick={() => handleAutoMapPdfs(false)}
                        variant="outlined"
                        size="small"
                        disabled={loading}
                      >
                        Khớp lại toàn bộ file
                      </Button>
                    )}
                  </Box>
                  {mappingStatus && (
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                      {mappingStatus}
                    </Typography>
                  )}
                  {unmatchedFiles.length > 0 && (
                    <Alert severity="info" sx={{ mt: 2 }}>
                      <Typography variant="caption" fontWeight={600} display="block" mb={0.5}>
                        Các file chưa gán vào outline (bạn có thể gán thủ công trên cây bài học bên dưới):
                      </Typography>
                      {unmatchedFiles.map((fn, idx) => (
                        <Typography key={idx} variant="caption" display="block">
                          • {fn}
                        </Typography>
                      ))}
                    </Alert>
                  )}
                </Paper>
              )}
            </>
          )}

          {renderMissingFilesAlert()}

          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
            <Button onClick={handleNext} variant="contained" disabled={!outline || outline.outline.length === 0}>Tiếp tục</Button>
          </Box>
        </>
      )}
      
      {activeStep === 1 && (
        <>
          <Paper sx={{ p: 2, mb: 3 }}>
            <Typography variant="subtitle1" fontWeight={600} mb={2}>Chuyển đổi sang định dạng Open edX</Typography>
            {renderMissingFilesAlert()}

            <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2 }}>
              <TextField
                label="Tổ chức (Org)"
                value={courseOrg}
                onChange={(e) => setCourseOrg(e.target.value)}
                size="small"
              />
              <TextField
                label="Mã khóa học (Course)"
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                size="small"
              />
              <TextField
                label="Đợt học (Run)"
                value={courseRun}
                onChange={(e) => setCourseRun(e.target.value)}
                size="small"
              />
            </Stack>

            {Object.keys(assessmentFormatCounts).length > 0 && (
              <Paper variant="outlined" sx={{ p: 2, mb: 2, bgcolor: '#fafafa' }}>
                <Typography variant="subtitle2" fontWeight={600} mb={1}>
                  Cấu hình tỷ trọng điểm (Grading Policy)
                </Typography>
                <Stack direction={{ xs: "column", sm: "row" }} spacing={2} flexWrap="wrap">
                  {Object.entries(assessmentFormatCounts).map(([fmt, cnt]) => (
                    <TextField
                      key={fmt}
                      label={`${fmt} (${cnt} bài) — %`}
                      type="number"
                      size="small"
                      value={effectiveGradingWeights[fmt] ?? 0}
                      onChange={(e) =>
                        setGradingWeights((prev) => ({
                          ...prev,
                          [fmt]: Math.max(0, Math.min(100, Number(e.target.value))),
                        }))
                      }
                      sx={{ width: 210 }}
                    />
                  ))}
                </Stack>
                {(() => {
                  const total = Object.values(effectiveGradingWeights).reduce((acc, v) => acc + v, 0);
                  return (
                    <Typography
                      variant="caption"
                      color={total === 100 ? "success.main" : "warning.main"}
                      display="block"
                      sx={{ mt: 1 }}
                    >
                      Tổng trọng số: {total}% {total !== 100 ? "(Khuyến nghị tổng bằng 100%)" : "(Hợp lệ)"}
                    </Typography>
                  );
                })()}
              </Paper>
            )}

            <TextField
              label="Tên file xuất ra (.tar.gz)"
              value={exportFilename}
              onChange={e => setExportFilename(e.target.value.replace(/[^a-zA-Z0-9-_\.]/g, ""))}
              size="small"
              sx={{ mb: 2, width: 300 }}
              helperText="Chỉ dùng chữ, số, dấu gạch ngang, gạch dưới, chấm. Không cần .tar.gz"
            />
            <Button onClick={handleConvert} variant="contained" disabled={!outline || outline.outline.length === 0 || loading} sx={{ mb: 2, ml: 2 }}>
              Chuyển đổi & Đóng gói
            </Button>
            {loading && <CircularProgress sx={{ ml: 2 }} />}
            <Typography variant="body2" sx={{ mt: 2, whiteSpace: 'pre-line' }}>{conversionLog}</Typography>
          </Paper>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
            <Button onClick={handleBack}>Quay lại</Button>
            <Button onClick={handleNext} variant="contained" disabled={!tarFile}>Tiếp tục</Button>
          </Box>
        </>
      )}
      
      {activeStep === 2 && (
        <>
          <Paper sx={{ p: 2, mb: 3 }}>
            <Typography variant="subtitle1" fontWeight={600} mb={2}>Đóng gói & Hướng dẫn Import</Typography>
            {tarFile ? (
              <>
                <Typography>File .tar.gz đã sẵn sàng:</Typography>
                <a href={getApiUrl(tarFile)} download>
                  <Button variant="contained" sx={{ mt: 1 }}>Tải về {exportFilename}.tar.gz</Button>
                </a>
                <Typography variant="body2" sx={{ mt: 2, whiteSpace: 'pre-line' }}>{conversionLog}</Typography>
                <Box sx={{ mt: 3 }}>
                  <Typography variant="h6">Hướng dẫn Import vào studio.daotao.ai</Typography>
                  <ol>
                    <li>Đăng nhập vào <b>studio.daotao.ai</b> với tài khoản giảng viên.</li>
                    <li>Vào khóa học bạn muốn thêm outline.</li>
                    <li>Chọn menu <b>Tools → Import</b>.</li>
                    <li>Tải lên file <b>.tar.gz</b> vừa tải về.</li>
                    <li>Chờ hệ thống xử lý và kiểm tra lại outline trên web.</li>
                  </ol>
                </Box>
              </>
            ) : (
              <Typography color="error">Chưa có file .tar.gz. Hãy thực hiện chuyển đổi ở bước trước.</Typography>
            )}
          </Paper>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
            <Button onClick={handleBack}>Quay lại</Button>
            <Button onClick={handleReset}>Làm lại từ đầu</Button>
          </Box>
        </>
      )}
      
      <Snackbar open={snackbar.open} autoHideDuration={6000} onClose={() => setSnackbar({...snackbar, open: false})}>
        <Alert onClose={() => setSnackbar({...snackbar, open: false})} severity={snackbar.severity} sx={{ width: '100%' }}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
} 