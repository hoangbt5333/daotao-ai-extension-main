// Nếu chưa cài: npm install @mui/x-date-pickers @date-io/dayjs dayjs
import React, { useState } from 'react';
import {
  Box, Typography, Paper, TextField, Button, CircularProgress, Stepper, Step, StepLabel,
  Chip, Stack, Alert, Divider, List, ListItem, ListItemText, IconButton, Collapse
} from '@mui/material';
import UploadIcon from '@mui/icons-material/Upload';
import EditIcon from '@mui/icons-material/Edit';
import HelpOutlineIcon from '@mui/icons-material/HelpOutline';
import AddIcon from '@mui/icons-material/Add';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import dayjs, { Dayjs } from 'dayjs';
import utc from 'dayjs/plugin/utc';
dayjs.extend(utc);
import PhotoCamera from '@mui/icons-material/PhotoCamera';
import Dialog from '@mui/material/Dialog';
import DialogTitle from '@mui/material/DialogTitle';
import DialogContent from '@mui/material/DialogContent';
import DialogActions from '@mui/material/DialogActions';

import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import InputLabel from '@mui/material/InputLabel';
import FormControl from '@mui/material/FormControl';
import { API_CONFIG } from '../config/api';
import { QuestionBankParseMode, QuestionBankWorkspaceState, useWorkspace } from '../context/WorkspaceContext';

const steps = [
  "Upload/Paste câu hỏi",
  "Xử lý & Kiểm tra format",
  "Quản lý tags & Export"
];

interface Question {
  name?: string;
  question: string;
  type: string;
  choices: string[];
  correct_answers: number[];
  correct_answer?: string;
  additional_answers?: string[];
  case_sensitive?: boolean;
  tolerance?: string;
  explanation?: string;
  tags: string[];
  topic?: string;
  is_valid?: boolean;
  errors?: string[];
  warnings?: string[];
  image_url?: string; // Added for image URL
}

export default function QuestionBankTool() {
  const { qbState, setQbState, resetQbState } = useWorkspace();

  const updateQbField = <K extends keyof QuestionBankWorkspaceState>(
    key: K,
    valOrUpdater: QuestionBankWorkspaceState[K] | ((prev: QuestionBankWorkspaceState[K]) => QuestionBankWorkspaceState[K])
  ) => {
    setQbState((prev) => ({
      ...prev,
      [key]:
        typeof valOrUpdater === "function"
          ? (valOrUpdater as (p: QuestionBankWorkspaceState[K]) => QuestionBankWorkspaceState[K])(prev[key])
          : valOrUpdater,
    }));
  };

  const activeStep = qbState.activeStep;
  const setActiveStep = (v: number | ((p: number) => number)) => updateQbField("activeStep", v);
  const questionPrefix = qbState.questionPrefix;
  const setQuestionPrefix = (v: string) => updateQbField("questionPrefix", v);
  const questionsText = qbState.questionsText;
  const setQuestionsText = (v: string) => updateQbField("questionsText", v);
  const userTags = qbState.userTags;
  const setUserTags = (v: string[] | ((p: string[]) => string[])) => updateQbField("userTags", v);
  const [tagsInput, setTagsInput] = useState<string>("");
  const tagsExplanation = qbState.tagsExplanation;
  const setTagsExplanation = (v: string) => updateQbField("tagsExplanation", v);
  const processedQuestions = qbState.processedQuestions as Question[];
  const setProcessedQuestions = (v: Question[] | ((p: Question[]) => Question[])) =>
    updateQbField("processedQuestions", v);
  const libraryName = qbState.libraryName;
  const setLibraryName = (v: string) => updateQbField("libraryName", v);
  const [loading, setLoading] = useState(false);
  const tarFile = qbState.tarFile;
  const setTarFile = (v: string | null) => updateQbField("tarFile", v);
  const org = qbState.org;
  const setOrg = (v: string) => updateQbField("org", v);
  const libraryCode = qbState.libraryCode;
  const setLibraryCode = (v: string) => updateQbField("libraryCode", v);
  const [startTime, setStartTime] = useState<Dayjs | null>(dayjs('2030-01-01T00:00:00Z'));
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editQuestion, setEditQuestion] = useState<Question | null>(null);
  const [editImage, setEditImage] = useState<File | null>(null);
  const [editTags, setEditTags] = useState<string[]>([]);
  const [editTagInput, setEditTagInput] = useState<string>("");
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  type ParseMode = QuestionBankParseMode;
  const parseMode = qbState.parseMode;
  const setParseMode = (v: ParseMode) => updateQbField("parseMode", v);
  const userFormat = qbState.userFormat;
  const setUserFormat = (v: string) => updateQbField("userFormat", v);
  const totalQuestions = qbState.totalQuestions;
  const setTotalQuestions = (v: number) => updateQbField("totalQuestions", v);
  const [showGuide, setShowGuide] = useState(false);
  const partialCreditMethod = qbState.partialCreditMethod;
  const setPartialCreditMethod = (v: 'none' | 'halves' | 'EDC') => updateQbField("partialCreditMethod", v);

  // Tạo bộ câu hỏi mới (làm sạch dữ liệu và về bước 1)
  const handleCreateNew = () => {
    resetQbState();
    setTagsInput("");
    closeEditDialog();
  };

  const BACKEND = API_CONFIG.BACKEND_URL;

  // Step 1: Upload/Paste questions
  const handleProcessQuestions = async () => {
    if (!questionsText.trim()) return;
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("questions_text", questionsText);
      formData.append("user_tags", JSON.stringify(userTags));
      formData.append("tags_explanation", tagsExplanation);
      // Gửi payload theo chế độ được chọn
      if (parseMode === 'llm') {
        // LLM: để AI phân tích, không gửi user_format
        formData.append("mode", "llm");
      } else if (parseMode === 'custom_single') {
        // Custom parser — một đáp án đúng: parse_questions_from_text()
        // hỗ trợ (x)/(!x)/( )/(!), de0/de1, @tag:
        formData.append("mode", "custom");
        // Không gửi user_format → backend dùng parse_questions_from_text()
      } else if (parseMode === 'multiple_select') {
        // Multiple Selection — nhiều đáp án đúng: parse_multiple_select_questions_from_text()
        formData.append("mode", "custom");
        formData.append("user_format", "multiple_select");
      } else if (parseMode === 'text_input' || parseMode === 'numerical' || parseMode === 'dropdown') {
        formData.append("mode", "custom");
        formData.append("user_format", parseMode);
      }
      const res = await fetch(`${BACKEND}/api/v1/questions/process`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      console.log("Response from process-questions:", data);
      if (data.success && data.questions) {
        const questionsArray: Question[] = Array.isArray(data.questions) ? data.questions : [];
        const prefix = questionPrefix.trim() || "Cau";
        const questionsWithNames = questionsArray.map((q, idx) => {
          const order = String(idx + 1).padStart(2, '0');
          return {
            ...q,
            name: q.name && q.name.trim() ? q.name.trim() : `${prefix}-${order}`
          };
        });
        setProcessedQuestions(questionsWithNames);
        setTotalQuestions(questionsWithNames.length);
        setActiveStep(1);
      } else {
        console.error("Invalid response format:", data);
        alert("Có lỗi xảy ra khi xử lý câu hỏi: " + data.message);
      }
    } catch (e) {
      console.error("Error processing questions:", e);
      alert("Có lỗi xảy ra khi xử lý câu hỏi");
    }
    setLoading(false);
  };

  // Step 2: Export Library
  const handleExportLibrary = async () => {
    if (!processedQuestions || processedQuestions.length === 0) {
      alert("Không có câu hỏi nào để export");
      return;
    }

    // Validation trước khi export theo loại câu hỏi
    for (let i = 0; i < processedQuestions.length; i++) {
      const q = processedQuestions[i];
      const qName = q.name || `Câu ${i + 1}`;
      if (q.type === 'text_input' || q.type === 'numerical') {
        const ans = (q.correct_answer ?? (q.correct_answers?.[0] !== undefined ? String(q.correct_answers[0]) : '')).trim();
        if (!ans) {
          alert(`Lỗi tại [${qName}]: Phải có đáp án đúng!`);
          return;
        }
        if (q.type === 'numerical' && isNaN(Number(ans))) {
          alert(`Lỗi tại [${qName}]: Đáp án số không hợp lệ ("${ans}")!`);
          return;
        }
      } else {
        if (!q.choices || q.choices.length < 2) {
          alert(`Lỗi tại [${qName}]: Phải có ít nhất 2 đáp án lựa chọn!`);
          return;
        }
        if (!q.correct_answers || q.correct_answers.length === 0) {
          alert(`Lỗi tại [${qName}]: Phải có ít nhất 1 đáp án đúng!`);
          return;
        }
      }
    }
    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("questions", JSON.stringify({ questions: processedQuestions }));
      formData.append("library_name", libraryName);
      formData.append("org", org);
      formData.append("library_code", libraryCode);
      // Convert startTime to UTC ISO string with T và Z
      const startIso = startTime ? startTime.toDate().toISOString().replace('.000', '') : '2030-01-01T00:00:00Z';
      formData.append("start_time", startIso);
      formData.append("partial_credit", partialCreditMethod);
      const res = await fetch(`${BACKEND}/api/v1/export/library`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      console.log("Export response:", data);
      if (data.success && data.tar_file) {
        setTarFile(data.tar_file);
        setActiveStep(2);
      } else {
        alert("Có lỗi xảy ra khi export Library: " + (data.message || "Unknown error"));
      }
    } catch (e) {
      console.error("Error exporting library:", e);
      alert("Có lỗi xảy ra khi export Library");
    }
    setLoading(false);
  };

  const closeEditDialog = () => {
    setShowExitConfirm(false);
    setEditIndex(null);
    setEditQuestion(null);
    setEditImage(null);
    setEditTags([]);
    setEditTagInput("");
  };

  const hasUnsavedEditChanges = (): boolean => {
    if (editIndex === null || !editQuestion) return false;
    if (editImage !== null) return true;

    const original = processedQuestions[editIndex];
    if (!original) return false;

    const originalTagInput = (original.tags || []).join(", ");
    if (editTagInput !== originalTagInput) return true;

    return (
      (editQuestion.type || 'multiple_choice') !== (original.type || 'multiple_choice') ||
      (editQuestion.name || '') !== (original.name || '') ||
      (editQuestion.question || '') !== (original.question || '') ||
      (editQuestion.explanation || '') !== (original.explanation || '') ||
      (editQuestion.correct_answer || '') !== (original.correct_answer || '') ||
      (editQuestion.tolerance || '') !== (original.tolerance || '') ||
      Boolean(editQuestion.case_sensitive) !== Boolean(original.case_sensitive) ||
      JSON.stringify(editQuestion.choices || []) !== JSON.stringify(original.choices || []) ||
      JSON.stringify(editQuestion.correct_answers || []) !== JSON.stringify(original.correct_answers || []) ||
      JSON.stringify(editQuestion.additional_answers || []) !== JSON.stringify(original.additional_answers || [])
    );
  };

  const handleEdit = (q: Question, idx: number) => {
    setShowExitConfirm(false);
    setEditIndex(idx);
    setEditQuestion({
      ...q,
      choices: q.choices ? [...q.choices] : [],
      correct_answers: q.correct_answers ? [...q.correct_answers] : [],
      additional_answers: q.additional_answers ? [...q.additional_answers] : [],
      tags: q.tags ? [...q.tags] : [],
    });
    setEditTags(q.tags || []);
    setEditTagInput((q.tags || []).join(", "));
    setEditImage(null);
  };
  const handleEditSave = () => {
    if (editIndex === null || !editQuestion) return;

    if (!editQuestion.question || !editQuestion.question.trim()) {
      alert("Nội dung câu hỏi không được để trống!");
      return;
    }

    let correctAnswers: number[] = [];
    if (editQuestion.type === 'text_input' || editQuestion.type === 'numerical') {
      const ans = (editQuestion.correct_answer || '').trim();
      if (!ans) {
        alert("Vui lòng nhập đáp án đúng!");
        return;
      }
      if (editQuestion.type === 'numerical' && isNaN(Number(ans))) {
        alert(`Đáp án số không hợp lệ ("${ans}")!`);
        return;
      }
    } else {
      if (!editQuestion.choices || editQuestion.choices.length < 2) {
        alert("Câu hỏi phải có ít nhất 2 đáp án lựa chọn!");
        return;
      }
      correctAnswers = Array.isArray(editQuestion.correct_answers)
        ? editQuestion.correct_answers.map(n => typeof n === 'string' ? parseInt(n) : n).filter(n => !isNaN(n))
        : [];
      if (correctAnswers.length === 0) {
        alert("Vui lòng chọn ít nhất 1 đáp án đúng!");
        return;
      }
    }

    const updated = [...processedQuestions];
    updated[editIndex] = {
      ...editQuestion,
      tags: editTags,
      image_url: editImage ? URL.createObjectURL(editImage) : editQuestion.image_url,
      correct_answers: correctAnswers,
      is_valid: true,
      errors: [],
    };
    setProcessedQuestions(updated);
    setTotalQuestions(updated.length);
    closeEditDialog();
  };
  const handleEditCancel = () => {
    if (hasUnsavedEditChanges()) {
      setShowExitConfirm(true);
      return;
    }
    closeEditDialog();
  };



  return (
    <Box>
      <Typography variant="h5" fontWeight={700} mb={2}>
        Ngân hàng câu hỏi - Tạo Library
      </Typography>
      <Stepper activeStep={activeStep} sx={{ mb: 3 }}>
        {steps.map((label) => (
          <Step key={label}>
            <StepLabel>{label}</StepLabel>
          </Step>
        ))}
      </Stepper>
      {activeStep === 0 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" mb={2}>Bước 1: Nhập câu hỏi</Typography>
          <FormControl
            sx={{
              mb: 2,
              width: { xs: '100%', sm: 'fit-content' },
              minWidth: { sm: 320 },
              maxWidth: '100%',
            }}
          >
            <InputLabel id="parse-mode-label">Loại câu hỏi / Chế độ xử lý</InputLabel>
            <Select
              labelId="parse-mode-label"
              value={parseMode}
              label="Loại câu hỏi / Chế độ xử lý"
              onChange={e => setParseMode(e.target.value as ParseMode)}
              sx={{
                '& .MuiSelect-select': {
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                },
              }}
            >
              <MenuItem value="custom_single">Một đáp án (Multiple Choice)</MenuItem>
              <MenuItem value="multiple_select">Nhiều đáp án (Multiple Select)</MenuItem>
              <MenuItem value="text_input">Nhập text (Text Input)</MenuItem>
              <MenuItem value="numerical">Nhập số (Numerical)</MenuItem>
              <MenuItem value="dropdown">Danh sách thả xuống (Dropdown)</MenuItem>
              <MenuItem value="llm">Để AI tự nhận diện (LLM)</MenuItem>
            </Select>
          </FormControl>
          {parseMode !== 'llm' && (
            <Box sx={{ mb: 2 }}>
              <Button
                size="small"
                variant="outlined"
                startIcon={<HelpOutlineIcon fontSize="small" />}
                onClick={() => setShowGuide(!showGuide)}
                sx={{ textTransform: 'none', fontWeight: 600, borderRadius: 2 }}
              >
                {showGuide ? "Đóng hướng dẫn cú pháp" : "Xem hướng dẫn cú pháp"}
              </Button>
            </Box>
          )}

          <Collapse in={showGuide && parseMode !== 'llm'} sx={{ mb: showGuide && parseMode !== 'llm' ? 2 : 0 }}>
            {parseMode === 'custom_single' && (
              <Alert severity="info" sx={{ mb: 1 }}>
                <strong>Hướng dẫn cú pháp — Một đáp án đúng (Open edX Standard):</strong><br/>
                <pre style={{ margin: '8px 0', fontFamily: 'monospace', fontSize: '0.85em', background: '#f5f5f5', padding: '8px', borderRadius: '4px' }}>
{`de0
Câu hỏi 1: Đáp án đúng ở dòng 3 (tất cả phương án đều được đảo ngẫu nhiên)?
(!) Phương án A (dòng đầu có dấu ! để kích hoạt xáo trộn đề thi)
( ) Phương án B (phương án sai)
(x) Phương án C (đáp án đúng)
(@) Phương án D (cố định ở cuối: Tất cả đều sai)

@tag: Chương 1, Tuần 1
Câu hỏi 2: Đáp án đúng ở ngay dòng đầu tiên?
(!x) Phương án A (vừa đúng vừa kích hoạt xáo trộn)
( ) Phương án B (sai)
( ) Phương án C (sai)`}
                </pre>
                <strong>Quy ước cú pháp:</strong><br/>
                • <strong>Dòng đầu tiên:</strong> Phải có <code>(!)</code> (nếu sai) hoặc <code>(!x)</code> (nếu đúng) để kích hoạt xáo trộn thứ tự đáp án khi thi.<br/>
                • <strong>Các dòng sau:</strong> Dùng <code>(x)</code> cho đáp án đúng bình thường, <code>( )</code> cho đáp án sai bình thường.<br/>
                • <strong>Cố định vị trí:</strong> Dùng <code>(@)</code> (hoặc <code>(@x)</code>) cho phương án không được xáo trộn (ví dụ câu *"Tất cả các phương án trên đều sai"*).<br/>
                • <strong>Gán nhãn:</strong> <code>de0</code>, <code>de1</code>… ở đầu block hoặc <code>@tag: tag1, tag2</code> ngay trước câu hỏi.
              </Alert>
            )}
            {parseMode === 'multiple_select' && (
              <Alert severity="info" sx={{ mb: 1 }}>
                <strong>Hướng dẫn cú pháp — Nhiều đáp án đúng:</strong><br/>
                <pre style={{ margin: '8px 0', fontFamily: 'monospace', fontSize: '0.85em', background: '#f5f5f5', padding: '8px', borderRadius: '4px' }}>
{`de0
@tag: Chuong1, BaiTap
Câu hỏi có nhiều đáp án đúng?
[x] Đáp án đúng 1
[x] Đáp án đúng 2
[ ] Đáp án sai 1
[ ] Đáp án sai 2`}
                </pre>
                • Dùng <code>[x]</code> cho các đáp án đúng, <code>[ ]</code> cho các đáp án sai.<br/>
                • <strong>Lưu ý:</strong> Ký hiệu <code>(!)</code> và <code>(@)</code> chỉ dùng cho câu một đáp án (Multiple Choice). Câu nhiều đáp án (Multiple Selection) không hỗ trợ xáo trộn hoặc cố định vị trí theo cơ chế này (ký hiệu ! và @ nếu có sẽ bị bỏ qua).<br/>
                • Có thể thêm <code>de0</code>, <code>de1</code>… hoặc <code>@tag: tag1, tag2</code> trước câu hỏi.
              </Alert>
            )}
            {parseMode === 'text_input' && (
              <Alert severity="info" sx={{ mb: 1 }}>
                <strong>Hướng dẫn cú pháp — Nhập text (Text Input):</strong><br/>
                <pre style={{ margin: '8px 0', fontFamily: 'monospace', fontSize: '0.85em', background: '#f5f5f5', padding: '8px', borderRadius: '4px' }}>
{`@tag: Chuong1
Điền từ còn thiếu (không phân biệt hoa thường)
= abc

Thủ đô của Việt Nam là gì? (phân biệt hoa thường)
= Hà Nội [cs]
or= Ha Noi`}
                </pre>
                • Dòng bắt đầu bằng <code>=</code> là đáp án đúng chính; thêm <code>or=</code> nếu muốn chấp nhận thêm đáp án phụ.<br/>
                • Thêm <code>[cs]</code> ở cuối đáp án <code>=</code> (ví dụ <code>= Hà Nội [cs]</code>) để bật <strong>phân biệt chữ hoa / chữ thường</strong> (mặc định không phân biệt).<br/>
                • Có thể thêm <code>[explanation] ... [explanation]</code> ở cuối câu hỏi để giải thích đáp án.<br/>
                • <strong>Mẹo ở Bước 2:</strong> Sau khi phân tích, bạn có thể nhấn chỉnh sửa câu hỏi ở <strong>Bước 2</strong> để thêm/sửa <strong>giải thích đáp án</strong> hoặc bật/tắt <strong>phân biệt chữ hoa và chữ thường</strong>.
              </Alert>
            )}
            {parseMode === 'numerical' && (
              <Alert severity="info" sx={{ mb: 1 }}>
                <strong>Hướng dẫn cú pháp — Nhập số (Numerical Input):</strong><br/>
                <pre style={{ margin: '8px 0', fontFamily: 'monospace', fontSize: '0.85em', background: '#f5f5f5', padding: '8px', borderRadius: '4px' }}>
{`@tag: Chuong1
Hãy tính kết quả biểu thức sau: 10/3
= 3.33 +-1%

Thời gian truyền 10MB qua 1Mbps là bao nhiêu giây?
= 80
[explanation]
10MB = 80M bits, thời gian = 80s
[explanation]`}
                </pre>
                • Dòng <code>= số</code> hoặc <code>= số +-sai_số</code> (ví dụ <code>+-1%</code> hoặc <code>+-0.01</code>).<br/>
                • Có thể thêm <code>[explanation] ... [explanation]</code> ở cuối câu hỏi để giải thích đáp án.<br/>
                • <strong>Mẹo ở Bước 2:</strong> Sau khi phân tích, bạn có thể nhấn chỉnh sửa câu hỏi ở <strong>Bước 2</strong> để thêm/sửa <strong>sai số cho phép</strong> và <strong>giải thích đáp án</strong>.
              </Alert>
            )}
            {parseMode === 'dropdown' && (
              <Alert severity="info" sx={{ mb: 1 }}>
                <strong>Hướng dẫn cú pháp — Danh sách thả xuống (Dropdown):</strong><br/>
                <pre style={{ margin: '8px 0', fontFamily: 'monospace', fontSize: '0.85em', background: '#f5f5f5', padding: '8px', borderRadius: '4px' }}>
{`@tag: Chuong1
Câu hỏi dạng dropdown:
[[sai 1, (đúng), sai 2]]`}
                </pre>
                • Liệt kê các lựa chọn trong <code>[[...]]</code> phân cách bằng dấu phẩy; bọc đáp án đúng trong dấu ngoặc đơn <code>(...)</code>.<br/>
                • Có thể thêm <code>[explanation] ... [explanation]</code> ở cuối câu hỏi để giải thích đáp án.<br/>
                • <strong>Mẹo ở Bước 2:</strong> Sau khi phân tích, bạn có thể nhấn chỉnh sửa câu hỏi ở <strong>Bước 2</strong> để thêm/sửa <strong>giải thích đáp án</strong>.
              </Alert>
            )}
          </Collapse>
          <TextField
            label="Tiền tố tên câu hỏi (tùy chọn)"
            fullWidth
            value={questionPrefix}
            onChange={e => setQuestionPrefix(e.target.value)}
            placeholder="Ví dụ: Cau, BaiTap, Q (mặc định là Cau)"
            helperText="Nếu để trống, tên câu hỏi sẽ tự động sinh dạng Cau-01, Cau-02..."
            sx={{ mb: 2 }}
          />
          <TextField
            label="Nhập hoặc dán danh sách câu hỏi"
            multiline
            minRows={8}
            size="small"
            fullWidth
            value={questionsText}
            onChange={e => setQuestionsText(e.target.value)}
            sx={{ mb: 2 }}
          />
          {/* Tags: nhập theo dấu phẩy */}
          <Typography variant="subtitle2" sx={{ mt: 2, mb: 1 }}>Tags:</Typography>
          <TextField
            fullWidth
            label="Tags (phân cách bằng dấu phẩy)"
            value={tagsInput}
            onChange={(e) => {
              setTagsInput(e.target.value);
              // Parse tags from comma-separated string
              const tags = e.target.value.split(',').map(tag => tag.trim()).filter(tag => tag.length > 0);
              setUserTags(tags);
            }}
            placeholder="Ví dụ: Module 3-1 bai 1, AI, Machine Learning"
            helperText="Nhập tags và phân cách bằng dấu phẩy (,)"
            sx={{ mb: 1 }}
          />
          {/* Hiển thị tags xem trước */}
          {userTags.length > 0 && (
            <Box sx={{ mb: 2 }}>
              <Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: 'block' }}>
                Tags đã nhập ({userTags.length}):
              </Typography>
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {userTags.map((tag, index) => (
                  <Chip
                    key={index}
                    label={tag}
                    size="small"
                    color="primary"
                    variant="outlined"
                    sx={{ mb: 1 }}
                  />
                ))}
              </Stack>
            </Box>
          )}
          <TextField
            label="Giải thích tags (nếu cần)"
            fullWidth
            value={tagsExplanation}
            onChange={e => setTagsExplanation(e.target.value)}
            sx={{ mb: 2 }}
          />
          <Button
            variant="contained"
            onClick={handleProcessQuestions}
            disabled={loading}
            startIcon={loading ? <CircularProgress size={20} /> : <UploadIcon />}
          >
            {loading ? "Đang xử lý..." : "Xử lý & Kiểm tra format"}
          </Button>
        </Paper>
      )}
      {activeStep === 1 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" mb={2}>Bước 2: Quản lý & Export</Typography>
          <Alert severity="info" sx={{ mb: 2 }}>
            <Typography variant="body2">
              <strong>Tổng số câu hỏi đã quét được:</strong> {totalQuestions} câu hỏi
            </Typography>
          </Alert>
          <TextField
            fullWidth
            label="Tên Library"
            value={libraryName}
            onChange={(e) => setLibraryName(e.target.value)}
            sx={{ mb: 2 }}
          />
          <TextField
            fullWidth
            label="Tên tổ chức (org) trên hệ thống"
            value={org}
            onChange={(e) => setOrg(e.target.value)}
            sx={{ mb: 2 }}
            helperText="Phải đúng với org của Library trên hệ thống daotao.ai"
          />
          <TextField
            fullWidth
            label="Mã thư viện (library code) trên hệ thống"
            value={libraryCode}
            onChange={(e) => setLibraryCode(e.target.value)}
            sx={{ mb: 2 }}
            helperText="Phải đúng với mã thư viện trên hệ thống daotao.ai (ví dụ: 2025-2)"
          />
          <LocalizationProvider dateAdapter={AdapterDayjs}>
            <DatePicker
              label="Ngày bắt đầu hiệu lực (start time)"
              value={startTime}
              onChange={(newValue: Dayjs | null) => setStartTime(newValue)}
              sx={{ mb: 2, width: '100%' }}
              slotProps={{ textField: { fullWidth: true, helperText: 'Chọn ngày bắt đầu hiệu lực cho Library (UTC)', size: 'medium' } }}
            />
          </LocalizationProvider>
          <List>
            {processedQuestions && processedQuestions.length > 0 ? (
              processedQuestions.map((q, index) => (
                <ListItem key={index} divider alignItems="flex-start">
                  <ListItemText
                    primary={
                      <Box component="span">
                        <strong style={{ color: '#1976d2', marginRight: 8 }}>
                          [{q.name || `Cau-${String(index + 1).padStart(2, '0')}`}]
                        </strong>
                        {q.question || "Câu hỏi không có nội dung"}
                      </Box>
                    }
                    secondary={
                      <Box>
                        {/* Question type and choices */}
                        <Typography variant="body2" color="text.secondary" mb={1}>
                          <strong>Loại:</strong> {q.type} | <strong>Đáp án:</strong>{' '}
                          {q.type === 'text_input' || q.type === 'numerical'
                            ? `${q.correct_answer || 'Không có'}${q.tolerance ? ` (±${q.tolerance})` : ''}${q.additional_answers?.length ? ` (hoặc: ${q.additional_answers.join(', ')})` : ''}${q.case_sensitive ? ' [Phân biệt hoa/thường]' : ''}`
                            : (q.correct_answers?.map(i => q.choices?.[i] || `Đáp án ${i}`).join(', ') || 'Không có')}
                        </Typography>
                        {/* Choices */}
                        {q.choices && q.choices.length > 0 && (
                          <Box mb={1}>
                            <Typography variant="body2" color="text.secondary">
                              <strong>Lựa chọn:</strong>
                            </Typography>
                            {q.choices.map((choice, i) => (
                              <Typography key={i} variant="body2" color="text.secondary" sx={{ ml: 2 }}>
                                {String.fromCharCode(65 + i)}. {choice}
                              </Typography>
                            ))}
                          </Box>
                        )}
                        {/* Cảnh báo không chặn (ignored !/@) */}
                        {q.warnings && q.warnings.length > 0 && (
                          <Alert severity="warning" sx={{ mt: 1, py: 0.5 }}>
                            {q.warnings.join("; ")}
                          </Alert>
                        )}
                        {/* Lỗi validation */}
                        {q.is_valid === false && q.errors && q.errors.length > 0 && (
                          <Alert severity="error" sx={{ mt: 1, py: 0.5 }}>
                            {q.errors.join("; ")}
                          </Alert>
                        )}
                        {/* Tags */}
                        <Stack direction="row" spacing={1} mt={1} flexWrap="wrap" useFlexGap>
                          {(q.tags && q.tags.length > 0 ? q.tags : userTags).map((tag, i) => (
                            <Chip key={i} label={tag} size="small" color="primary" />
                          ))}
                        </Stack>
                        {/* Topic */}
                        {q.topic && (
                          <Typography variant="body2" color="text.secondary" mt={1}>
                            <strong>Chủ đề:</strong> {q.topic}
                          </Typography>
                        )}
                        {/* Ảnh */}
                        {q.image_url && (
                          <Box mt={1}>
                            <img src={q.image_url} alt="img" style={{ maxWidth: 200, maxHeight: 120 }} />
                          </Box>
                        )}
                      </Box>
                    }
                  />
                  <IconButton onClick={() => handleEdit(q, index)}>
                    <EditIcon />
                  </IconButton>
                </ListItem>
              ))
            ) : (
              <ListItem>
                <ListItemText
                  primary="Chưa có câu hỏi nào được xử lý"
                  secondary="Vui lòng quay lại bước 1 để nhập câu hỏi"
                />
              </ListItem>
            )}
          </List>
          {/* Dialog chỉnh sửa câu hỏi */}
          <Dialog open={editIndex !== null} onClose={handleEditCancel} maxWidth="sm" fullWidth>
            <DialogTitle sx={{ pb: 1 }}>Chỉnh sửa câu hỏi</DialogTitle>
            <DialogContent>
              <FormControl fullWidth size="small" sx={{ mt: 1, mb: 1.5 }}>
                <InputLabel id="type-label">Loại câu hỏi</InputLabel>
                <Select
                  labelId="type-label"
                  value={editQuestion?.type || 'multiple_choice'}
                  label="Loại câu hỏi"
                  onChange={e => {
                    const newType = e.target.value as any;
                    setEditQuestion(q => {
                      if (!q) return q;
                      let newCorrectAnswers = [...(q.correct_answers || [])];
                      if (newType === 'multiple_choice' || newType === 'dropdown') {
                        // Chuyển sang 1 đáp án: giữ đáp án đầu tiên nếu có
                        newCorrectAnswers = newCorrectAnswers.length > 0 ? [newCorrectAnswers[0]] : [];
                      } else if (newType === 'multiple_select') {
                        // Chuyển sang nhiều đáp án: giữ nguyên mảng đáp án đã chọn
                        newCorrectAnswers = [...newCorrectAnswers];
                      }
                      return {
                        ...q,
                        type: newType,
                        correct_answers: newCorrectAnswers
                      };
                    });
                  }}
                >
                  <MenuItem value="multiple_choice">Trắc nghiệm 1 đáp án</MenuItem>
                  <MenuItem value="multiple_select">Trắc nghiệm nhiều đáp án</MenuItem>
                  <MenuItem value="dropdown">Danh sách thả xuống (dropdown)</MenuItem>
                  <MenuItem value="text_input">Nhập text (text input)</MenuItem>
                  <MenuItem value="numerical">Nhập số (numerical)</MenuItem>
                </Select>
              </FormControl>
              <TextField
                fullWidth
                size="small"
                label="Tên câu hỏi (Display Name)"
                value={editQuestion?.name || ''}
                onChange={e => setEditQuestion(q => q ? { ...q, name: e.target.value } : q)}
                placeholder="Ví dụ: Cau-01, BaiTap-01"
                helperText="Tên hiển thị của câu hỏi trong Library / khóa học"
                sx={{ mb: 1.5 }}
              />
              <TextField
                fullWidth
                size="small"
                multiline
                minRows={1}
                label="Nội dung câu hỏi"
                value={editQuestion?.question || ''}
                onChange={e => setEditQuestion(q => q ? { ...q, question: e.target.value } : q)}
                sx={{ mb: 1.5 }}
              />
              {/* Đáp án: hiển thị cho multiple_choice, multiple_select, dropdown */}
              {(editQuestion?.type === 'multiple_choice' || editQuestion?.type === 'multiple_select' || editQuestion?.type === 'dropdown') && (
                <>
                  <Typography variant="subtitle2" sx={{ mt: 1, mb: 1 }}>Các lựa chọn đáp án:</Typography>
                  {editQuestion?.choices?.map((choice, i) => (
                    <Box key={i} display="flex" alignItems="center" sx={{ mb: 1 }}>
                      <TextField
                        value={choice}
                        onChange={e => setEditQuestion(q => q ? { ...q, choices: q.choices.map((c, idx) => idx === i ? e.target.value : c) } : q)}
                        size="small"
                        sx={{ flex: 1, mr: 1 }}
                        label={`Đáp án ${String.fromCharCode(65 + i)}`}
                      />
                      {editQuestion?.type === 'multiple_select' ? (
                        <Checkbox
                          checked={editQuestion.correct_answers?.includes(i) || false}
                          onChange={e => setEditQuestion(q => q ? { ...q, correct_answers: e.target.checked ? [...(q.correct_answers || []), i] : (q.correct_answers || []).filter(idx => idx !== i) } : q)}
                          color="primary"
                        />
                      ) : (
                        <Radio
                          checked={editQuestion.correct_answers?.[0] === i}
                          onChange={() => setEditQuestion(q => q ? { ...q, correct_answers: [i] } : q)}
                          color="primary"
                        />
                      )}
                      <Button color="error" onClick={() => setEditQuestion(q => q ? { ...q, choices: q.choices.filter((_, idx) => idx !== i), correct_answers: (q.correct_answers || []).filter(idx => idx !== i) } : q)} size="small">Xóa</Button>
                    </Box>
                  ))}
                  <Button variant="outlined" onClick={() => setEditQuestion(q => q ? { ...q, choices: [...(q.choices || []), ''] } : q)} sx={{ mb: 2 }}>Thêm đáp án</Button>
                </>
              )}
              {/* Đáp án cho text_input */}
              {editQuestion?.type === 'text_input' && (
                <Box sx={{ mb: 1.5 }}>
                  <FormControlLabel
                    sx={{ mb: 1 }}
                    control={
                      <Checkbox
                        size="small"
                        checked={Boolean(editQuestion.case_sensitive)}
                        onChange={e => setEditQuestion(q => q ? { ...q, case_sensitive: e.target.checked } : q)}
                      />
                    }
                    label="Phân biệt chữ hoa và chữ thường (case sensitive)"
                  />
                  <TextField
                    fullWidth
                    size="small"
                    multiline
                    minRows={1}
                    label="Đáp án đúng"
                    value={editQuestion.correct_answer || ''}
                    onChange={e => setEditQuestion(q => q ? { ...q, correct_answer: e.target.value } : q)}
                    sx={{ mb: 1.5 }}
                  />
                  <TextField
                    fullWidth
                    size="small"
                    multiline
                    minRows={1}
                    label="Đáp án chấp nhận thêm (mỗi dòng 1 đáp án, tùy chọn)"
                    value={(editQuestion.additional_answers || []).join('\n')}
                    onChange={e => {
                      const extras = e.target.value.split('\n').map(s => s.trim()).filter(Boolean);
                      setEditQuestion(q => q ? { ...q, additional_answers: extras } : q);
                    }}
                  />
                </Box>
              )}
              {/* Đáp án cho numerical */}
              {editQuestion?.type === 'numerical' && (
                <Box sx={{ mb: 1.5 }}>
                  <TextField
                    fullWidth
                    size="small"
                    label="Đáp án số"
                    value={editQuestion.correct_answer || ''}
                    onChange={e => setEditQuestion(q => q ? { ...q, correct_answer: e.target.value } : q)}
                    placeholder="Ví dụ: 80 hoặc 3.33"
                    sx={{ mb: 1.5 }}
                  />
                  <TextField
                    fullWidth
                    size="small"
                    label="Sai số cho phép (tùy chọn)"
                    value={editQuestion.tolerance || ''}
                    onChange={e => setEditQuestion(q => q ? { ...q, tolerance: e.target.value } : q)}
                    placeholder="Ví dụ: 1% hoặc 0.01"
                  />
                </Box>
              )}
              <TextField
                fullWidth
                size="small"
                multiline
                minRows={1}
                label="Giải thích đáp án (tùy chọn)"
                value={editQuestion?.explanation || ''}
                onChange={e => setEditQuestion(q => q ? { ...q, explanation: e.target.value } : q)}
                sx={{ mb: 1.5 }}
              />
                             {/* Tags: nhập theo dấu phẩy */}
               <Typography variant="subtitle2" sx={{ mt: 1, mb: 0.5 }}>Tags:</Typography>
               <TextField
                 fullWidth
                 size="small"
                 label="Tags (phân cách bằng dấu phẩy)"
                 value={editTagInput}
                 onChange={(e) => {
                   setEditTagInput(e.target.value);
                   // Parse tags from comma-separated string
                   const tags = e.target.value.split(',').map(tag => tag.trim()).filter(tag => tag.length > 0);
                   setEditTags(tags);
                 }}
                 placeholder="Ví dụ: Module 3-1 bai 1, AI, Machine Learning"
                 helperText="Nhập tags và phân cách bằng dấu phẩy (,)"
                 sx={{ mb: 1 }}
               />
               {/* Hiển thị tags xem trước trong dialog */}
               {editTags.length > 0 && (
                 <Box sx={{ mb: 2 }}>
                   <Typography variant="caption" color="text.secondary" sx={{ mb: 1, display: 'block' }}>
                     Tags đã nhập ({editTags.length}):
                   </Typography>
                   <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                     {editTags.map((tag, index) => (
                       <Chip
                         key={index}
                         label={tag}
                         size="small"
                         color="primary"
                         variant="outlined"
                         sx={{ mb: 1 }}
                       />
                     ))}
                   </Stack>
                 </Box>
               )}
              <Button
                variant="contained"
                component="label"
                startIcon={<PhotoCamera />}
                sx={{ mb: 2 }}
              >
                Thêm ảnh
                <input
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={e => setEditImage(e.target.files?.[0] || null)}
                />
              </Button>
              {editImage && (
                <Typography variant="body2" color="text.secondary" mb={1}>
                  Đã chọn: {editImage.name}
                </Typography>
              )}
              {editQuestion?.image_url && !editImage && (
                <Box mt={1}>
                  <img src={editQuestion.image_url} alt="img" style={{ maxWidth: 200, maxHeight: 120 }} />
                </Box>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={handleEditCancel}>Hủy</Button>
              <Button onClick={handleEditSave} variant="contained">Lưu</Button>
            </DialogActions>
          </Dialog>

          {/* Dialog xác nhận thoát khi có thay đổi chưa lưu */}
          <Dialog
            open={showExitConfirm}
            onClose={() => setShowExitConfirm(false)}
            maxWidth="xs"
            fullWidth
          >
            <DialogTitle>Xác nhận thoát</DialogTitle>
            <DialogContent>
              <Typography variant="body2">
                Bạn có thay đổi chưa được lưu. Bạn có chắc chắn muốn thoát khỏi form chỉnh sửa không?
              </Typography>
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setShowExitConfirm(false)}>Ở lại</Button>
              <Button onClick={closeEditDialog} color="error" variant="contained">
                Thoát
              </Button>
            </DialogActions>
          </Dialog>

          {/* Tùy chọn Partial Credit cho câu nhiều đáp án */}
          {processedQuestions.some(q => q.type === 'multiple_select') && (
            <Box sx={{ mb: 3, p: 2, bgcolor: '#fbfbfb', borderRadius: 2, border: '1px solid #e0e0e0' }}>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                Chế độ tính điểm câu nhiều đáp án (Partial Credit):
              </Typography>
              <RadioGroup
                value={partialCreditMethod}
                onChange={e => setPartialCreditMethod(e.target.value as 'none' | 'halves' | 'EDC')}
              >
                <FormControlLabel
                  value="none"
                  control={<Radio size="small" />}
                  label={
                    <Box sx={{ py: 0.5 }}>
                      <Typography variant="body2" fontWeight={600}>Mặc định (All-or-nothing)</Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Đúng và đủ mới có điểm.
                      </Typography>
                    </Box>
                  }
                />
                <FormControlLabel
                  value="halves"
                  control={<Radio size="small" />}
                  label={
                    <Box sx={{ py: 0.5 }}>
                      <Typography variant="body2" fontWeight={600}>Halves</Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Sai/thiếu 1 lỗi còn 1/2 điểm, 2 lỗi còn 1/4, từ 3 lỗi là 0.
                      </Typography>
                    </Box>
                  }
                />
                <FormControlLabel
                  value="EDC"
                  control={<Radio size="small" />}
                  label={
                    <Box sx={{ py: 0.5 }}>
                      <Typography variant="body2" fontWeight={600}>EDC (Every Decision Counts)</Typography>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Điểm theo tỷ lệ các lựa chọn quyết định đúng, kể cả không chọn phương án sai, nên có thể được điểm khi chọn rất ít.
                      </Typography>
                    </Box>
                  }
                />
              </RadioGroup>
            </Box>
          )}
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
            <Button
              variant="outlined"
              onClick={() => setActiveStep(0)}
              disabled={loading}
            >
              ← Quay lại Bước 1
            </Button>
            <Button
              variant="contained"
              onClick={handleExportLibrary}
              disabled={loading}
              startIcon={loading ? <CircularProgress size={20} /> : <UploadIcon />}
            >
              {loading ? "Đang export..." : "Export Library"}
            </Button>
          </Box>
        </Paper>
      )}
      {activeStep === 2 && (
        <Paper sx={{ p: 3 }}>
          <Typography variant="h6" mb={2}>Bước 3: Hoàn thành</Typography>
          {tarFile && (
            <>
              <Alert severity="success" sx={{ mb: 2 }}>
                Đã tạo Library thành công!
              </Alert>
              <a href={`${BACKEND}${tarFile}`} download>
                <Button variant="contained" sx={{ mb: 2 }}>
                  Tải về {libraryName}.tar.gz
                </Button>
              </a>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
                <strong>Hướng dẫn Import vào daotao.ai:</strong>
                {'\n'}1. Đăng nhập vào studio.daotao.ai
                {'\n'}2. Vào Libraries → Import
                {'\n'}3. Upload file .tar.gz vừa tải về
                {'\n'}4. Chọn chế độ Expand hoặc Replace
                {'\n'}5. Kiểm tra lại câu hỏi trong Library
              </Typography>
            </>
          )}
          <Box sx={{ mt: 3, display: 'flex', gap: 2, alignItems: 'center' }}>
            <Button
              variant="outlined"
              onClick={() => setActiveStep(1)}
            >
              ← Quay lại Bước 2
            </Button>
            <Button
              variant="contained"
              color="primary"
              startIcon={<AddIcon />}
              onClick={handleCreateNew}
            >
              Tạo bộ câu hỏi mới
            </Button>
          </Box>
      </Paper>
      )}
    </Box>
  );
} 