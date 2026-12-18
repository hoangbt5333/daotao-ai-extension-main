import React, { useState } from "react";
import { 
  Box, 
  Button, 
  IconButton, 
  Dialog, 
  DialogTitle, 
  DialogContent, 
  DialogActions, 
  TextField, 
  Typography, 
  Paper,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  List,
  ListItem,
  ListItemText,
  Divider,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Chip,
  Stack
} from "@mui/material";
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import DownloadIcon from '@mui/icons-material/Download';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import VideoFileIcon from '@mui/icons-material/VideoFile';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import DescriptionIcon from '@mui/icons-material/Description';
import AudioFileIcon from '@mui/icons-material/AudioFile';
import CodeIcon from '@mui/icons-material/Code';
import UploadIcon from '@mui/icons-material/Upload';
import QuizIcon from '@mui/icons-material/Quiz';
import LinkIcon from '@mui/icons-material/Link';
import AssignmentIcon from '@mui/icons-material/Assignment';
import RefreshIcon from '@mui/icons-material/Refresh';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';

// Outline data type
export interface SavedAssessmentOption {
  assessment_id: string;
  title: string;
  format: string;
  graded: boolean;
  is_time_limited: boolean;
  default_time_limit_minutes: number;
  total_units: number;
  total_blocks: number;
  total_questions_snapshot: number;
  library_display_name?: string;
  created_at?: string;
}

export interface OutlineUnit {
  title: string;
  type?: 'video' | 'pdf' | 'docx' | 'text' | 'video_pdf' | 'audio' | 'embed' | 'video_quiz' | 'link';
  file?: File | null;
  fileUrl?: string;
  video_url?: string; // For video, video_pdf, video_quiz types
  pdf_file?: string; // For video_pdf type
  audio_file?: string; // For audio type
  embed_code?: string; // For embed type (iframe, GDrive, SharePoint)
  link_url?: string; // For link type (external URL)
  html_content?: string; // For text type
  quiz_file?: string; // For video_quiz type (.txt filename)
  content?: string; // For quiz file or general content
}

export interface OutlineSubsection {
  title: string;
  units: OutlineUnit[];
  kind?: 'lesson' | 'assessment';
  assessment_id?: string;
  assessment_format?: string;
  is_time_limited?: boolean;
  default_time_limit_minutes?: number;
  assessment_data?: Record<string, unknown>;
}

export interface OutlineChapter {
  title: string;
  subsections: OutlineSubsection[];
}

export interface OutlineData {
  outline: OutlineChapter[];
}

// Main component
export default function EditableOutlineTree({
  outlineData,
  onChange,
  savedAssessments = [],
  onRefreshAssessments,
}: {
  outlineData: OutlineData;
  onChange: (data: OutlineData) => void;
  savedAssessments?: SavedAssessmentOption[];
  onRefreshAssessments?: () => void;
}) {
  // Ensure outlineData has the correct structure
  const safeOutlineData = outlineData || { outline: [] };
  const outline = safeOutlineData.outline || [];
  
  // Debug logging
  console.log("EditableOutlineTree received outlineData:", outlineData);
  console.log("Safe outline data:", safeOutlineData);
  console.log("Outline array:", outline);
  
  const [editDialog, setEditDialog] = useState<null | { 
    type: 'chapter'|'subsection'|'unit', 
    chapterIdx?: number, 
    subIdx?: number, 
    unitIdx?: number, 
    value: string, 
    mode: 'edit'|'add',
    unitType?: 'video' | 'pdf' | 'docx' | 'text' | 'video_pdf' | 'audio' | 'embed' | 'video_quiz' | 'link',
    unitFile?: File | null,
    pdfFile?: File | null,
    videoUrl?: string,
    embedCode?: string,
    linkUrl?: string,
    textContent?: string,
    quizFileName?: string
  }>(null);

  const [assessmentDialog, setAssessmentDialog] = useState<null | {
    mode: 'in_chapter' | 'new_final_chapter';
    chapterIdx?: number;
    chapterTitle: string;
    subsectionTitle: string;
    selectedId: string;
    uploadedSnapshot: Record<string, unknown> | null;
    uploadedFileName: string;
    error: string;
  }>(null);

  const openAssessmentDialog = (mode: 'in_chapter' | 'new_final_chapter', chapterIdx?: number) => {
    if (onRefreshAssessments) onRefreshAssessments();
    const defaultItem =
      mode === 'new_final_chapter'
        ? savedAssessments.find((a) => a.is_time_limited || a.format === 'Final Exam') || savedAssessments[0]
        : savedAssessments.find((a) => a.format === 'Homework' && !a.is_time_limited) || savedAssessments[0];

    setAssessmentDialog({
      mode,
      chapterIdx,
      chapterTitle: mode === 'new_final_chapter' ? 'Kiểm tra cuối khóa' : '',
      subsectionTitle: defaultItem?.title || (mode === 'new_final_chapter' ? 'Bài kiểm tra cuối khóa' : 'Homework cuối chương'),
      selectedId: defaultItem?.assessment_id || '',
      uploadedSnapshot: null,
      uploadedFileName: '',
      error: '',
    });
  };

  const handleUploadAssessmentJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !assessmentDialog) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      if (!parsed || typeof parsed !== 'object' || !parsed.exam_config || !parsed.library_snapshot) {
        setAssessmentDialog({
          ...assessmentDialog,
          error: 'File JSON không đúng định dạng Homework/Exam (.hw.json).',
        });
        return;
      }
      setAssessmentDialog({
        ...assessmentDialog,
        selectedId: '',
        uploadedSnapshot: parsed,
        uploadedFileName: file.name,
        subsectionTitle: parsed.title || assessmentDialog.subsectionTitle,
        error: '',
      });
    } catch {
      setAssessmentDialog({
        ...assessmentDialog,
        error: 'Không thể đọc file JSON.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveAssessmentToTree = () => {
    if (!assessmentDialog) return;
    const newData: OutlineData = JSON.parse(JSON.stringify(safeOutlineData));
    let newSub: OutlineSubsection;

    if (assessmentDialog.uploadedSnapshot) {
      const snap = assessmentDialog.uploadedSnapshot;
      newSub = {
        title: assessmentDialog.subsectionTitle.trim() || (snap.title as string) || 'Bài tập',
        units: [],
        kind: 'assessment',
        assessment_id: (snap.assessment_id as string) || undefined,
        assessment_format: (snap.format as string) || 'Homework',
        is_time_limited: Boolean(snap.is_time_limited),
        default_time_limit_minutes: Number(snap.default_time_limit_minutes || 0),
        assessment_data: snap,
      };
    } else if (assessmentDialog.selectedId) {
      const found = savedAssessments.find((a) => a.assessment_id === assessmentDialog.selectedId);
      if (!found) {
        setAssessmentDialog({ ...assessmentDialog, error: 'Vui lòng chọn 1 bài Homework/Đề thi hoặc tải file .json.' });
        return;
      }
      newSub = {
        title: assessmentDialog.subsectionTitle.trim() || found.title,
        units: [],
        kind: 'assessment',
        assessment_id: found.assessment_id,
        assessment_format: found.format,
        is_time_limited: found.is_time_limited,
        default_time_limit_minutes: found.default_time_limit_minutes,
      };
    } else {
      setAssessmentDialog({ ...assessmentDialog, error: 'Vui lòng chọn 1 bài đã lưu tạm hoặc tải file .hw.json.' });
      return;
    }

    if (assessmentDialog.mode === 'new_final_chapter') {
      newData.outline.push({
        title: assessmentDialog.chapterTitle.trim() || 'Kiểm tra cuối khóa',
        subsections: [newSub],
      });
    } else if (assessmentDialog.chapterIdx !== undefined) {
      newData.outline[assessmentDialog.chapterIdx].subsections.push(newSub);
    }

    onChange(newData);
    setAssessmentDialog(null);
  };

  const handleMoveSubsection = (chapterIdx: number, subIdx: number, delta: -1 | 1) => {
    const newData: OutlineData = JSON.parse(JSON.stringify(safeOutlineData));
    const subs = newData.outline[chapterIdx]?.subsections;
    if (!subs) return;
    const targetIdx = subIdx + delta;
    if (targetIdx < 0 || targetIdx >= subs.length) return;
    const [moved] = subs.splice(subIdx, 1);
    subs.splice(targetIdx, 0, moved);
    onChange(newData);
  };

  // Log dữ liệu outline để debug
  console.log('OutlineData:', safeOutlineData);

  // Handlers for edit/add/delete
  const handleEdit = (type: 'chapter'|'subsection'|'unit', idxs: any, value: string) => {
    if (type === 'unit') {
      const { chapterIdx, subIdx, unitIdx } = idxs;
      const unit = safeOutlineData.outline[chapterIdx]?.subsections[subIdx]?.units[unitIdx];
      setEditDialog({ 
        type, 
        ...idxs, 
        value, 
        mode: 'edit',
        unitType: unit?.type || 'text',
        unitFile: unit?.file || (unit?.audio_file ? new File([], unit.audio_file) : null),
        pdfFile: unit?.pdf_file ? new File([], unit.pdf_file) : null,
        videoUrl: unit?.video_url || '',
        embedCode: unit?.embed_code || '',
        linkUrl: unit?.link_url || (unit?.type === 'link' ? unit?.content : '') || '',
        textContent: unit?.html_content || (unit?.type === 'text' ? unit?.content : '') || '',
        quizFileName: unit?.quiz_file || (unit?.type === 'video_quiz' ? unit?.content : '') || ''
      });
    } else {
    setEditDialog({ type, ...idxs, value, mode: 'edit' });
    }
  };
  
  const handleAdd = (type: 'chapter'|'subsection'|'unit', idxs: any) => {
    if (type === 'unit') {
      setEditDialog({ type, ...idxs, value: '', mode: 'add', unitType: 'text', unitFile: null });
    } else {
    setEditDialog({ type, ...idxs, value: '', mode: 'add' });
    }
  };
  
  const handleDelete = (type: 'chapter'|'subsection'|'unit', idxs: any) => {
    const newData = JSON.parse(JSON.stringify(safeOutlineData));
    if (type === 'chapter') newData.outline.splice(idxs.chapterIdx, 1);
    if (type === 'subsection') newData.outline[idxs.chapterIdx].subsections.splice(idxs.subIdx, 1);
    if (type === 'unit') newData.outline[idxs.chapterIdx].subsections[idxs.subIdx].units.splice(idxs.unitIdx, 1);
    onChange(newData);
  };
  
  const handleDialogSave = () => {
    if (!editDialog) return;
    const { type, chapterIdx, subIdx, unitIdx, value, mode, unitType, unitFile, pdfFile, videoUrl, embedCode, linkUrl, textContent, quizFileName } = editDialog;
    const newData = JSON.parse(JSON.stringify(safeOutlineData));
    
    if (type === 'chapter') {
      if (mode === 'edit' && chapterIdx !== undefined) newData.outline[chapterIdx].title = value;
      if (mode === 'add') newData.outline.push({ title: value, subsections: [] });
    }
    if (type === 'subsection' && chapterIdx !== undefined) {
      if (mode === 'edit' && subIdx !== undefined) newData.outline[chapterIdx].subsections[subIdx].title = value;
      if (mode === 'add') newData.outline[chapterIdx].subsections.push({ title: value, units: [] });
    }
    if (type === 'unit' && chapterIdx !== undefined && subIdx !== undefined) {
      const unitData: any = { 
        title: value,
        type: unitType || 'text',
        file: unitFile || null
      };
      
      // Add video_url for video, video_pdf, and video_quiz types
      if ((unitType === 'video' || unitType === 'video_pdf' || unitType === 'video_quiz') && videoUrl) {
        unitData.video_url = videoUrl;
      }
      
      // Add pdf_file for video_pdf type
      if (unitType === 'video_pdf' && pdfFile) {
        unitData.pdf_file = pdfFile.name;
      }

      // Add audio_file for audio type
      if (unitType === 'audio' && unitFile) {
        unitData.audio_file = unitFile.name;
      }

      // Add embed_code for embed type
      if (unitType === 'embed' && embedCode) {
        unitData.embed_code = embedCode;
      }

      // Add link_url for link type
      if (unitType === 'link' && linkUrl) {
        unitData.link_url = linkUrl;
        unitData.content = linkUrl;
      }

      // Add html_content for text type
      if (unitType === 'text' && textContent) {
        unitData.html_content = textContent;
        unitData.content = textContent;
      }

      // Add quiz_file for video_quiz type
      if (unitType === 'video_quiz') {
        const qName = unitFile ? unitFile.name : (quizFileName || '');
        if (qName) {
          unitData.quiz_file = qName;
          unitData.content = qName;
        }
      }
      
      if (mode === 'edit' && unitIdx !== undefined) {
        newData.outline[chapterIdx].subsections[subIdx].units[unitIdx] = {
          ...newData.outline[chapterIdx].subsections[subIdx].units[unitIdx],
          ...unitData
        };
      }
      if (mode === 'add') newData.outline[chapterIdx].subsections[subIdx].units.push(unitData);
    }
    onChange(newData);
    setEditDialog(null);
  };

  const getUnitIcon = (type?: string) => {
    switch (type) {
      case 'video': return <VideoFileIcon fontSize="small" />;
      case 'pdf': return <PictureAsPdfIcon fontSize="small" />;
      case 'audio': return <AudioFileIcon fontSize="small" />;
      case 'embed': return <CodeIcon fontSize="small" />;
      case 'link': return <LinkIcon fontSize="small" />;
      case 'docx': return <DescriptionIcon fontSize="small" />;
      case 'video_pdf': return <VideoFileIcon fontSize="small" />;
      case 'video_quiz': return <QuizIcon fontSize="small" />;
      default: return null;
    }
  };

  const getUnitTypeLabel = (type?: string) => {
    switch (type) {
      case 'video': return 'Video';
      case 'pdf': return 'PDF';
      case 'audio': return 'Audio (.mp3)';
      case 'embed': return 'Nhúng (Embed / Iframe)';
      case 'link': return 'Liên kết ngoài (Link)';
      case 'docx': return 'DOCX';
      case 'video_pdf': return 'Video + PDF';
      case 'video_quiz': return 'Video Quiz (In-Video)';
      default: return 'Text';
    }
  };

  // Download JSON
  const handleDownload = () => {
    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(safeOutlineData, null, 2));
    const a = document.createElement('a');
    a.href = dataStr;
    a.download = 'outline.json';
    a.click();
  };

  return (
    <Paper sx={{ p: 2, mb: 3 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h6" fontWeight={600}>Outline (có thể chỉnh sửa):</Typography>
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
          <Button 
            variant="outlined" 
            startIcon={<AddIcon />} 
            onClick={() => handleAdd('chapter', {})}
          >
            Thêm Chương
          </Button>
          <Button
            variant="outlined"
            color="secondary"
            startIcon={<AssignmentIcon />}
            onClick={() => openAssessmentDialog('new_final_chapter')}
          >
            Thêm Chương Thi cuối khóa
          </Button>
          <Button 
            variant="outlined" 
            startIcon={<DownloadIcon />} 
            onClick={handleDownload}
          >
            Tải về JSON
          </Button>
        </Box>
      </Box>

      {outline.length === 0 ? (
        <Typography color="text.secondary" sx={{ textAlign: 'center', py: 4 }}>
          Chưa có outline để hiển thị. Hãy thêm chương đầu tiên!
        </Typography>
      ) : (
        <Box>
          {outline.map((chapter, cIdx) => (
            <Accordion key={`chapter-${cIdx}`} sx={{ mb: 1 }}>
              <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                  <Typography fontWeight={600} sx={{ flexGrow: 1 }}>
                    Chương {cIdx + 1}: {chapter.title}
                  </Typography>
                  <IconButton 
                    size="small" 
                    onClick={(e) => {
                      e.stopPropagation();
                      handleEdit('chapter', { chapterIdx: cIdx }, chapter.title);
                    }}
                  >
                    <EditIcon fontSize="small" />
                  </IconButton>
                  <IconButton 
                    size="small" 
                    onClick={(e) => {
                      e.stopPropagation();
                      handleAdd('subsection', { chapterIdx: cIdx });
                    }}
                  >
                    <AddIcon fontSize="small" />
                  </IconButton>
                  <IconButton 
                    size="small" 
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDelete('chapter', { chapterIdx: cIdx });
                    }}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Box>
              </AccordionSummary>
              <AccordionDetails>
                {chapter.subsections.length === 0 ? (
                  <Box sx={{ textAlign: 'center', py: 2 }}>
                    <Typography color="text.secondary" sx={{ mb: 1.5 }}>
                      Chưa có mục nhỏ nào. Hãy thêm mục nhỏ đầu tiên hoặc gắn Homework!
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      color="secondary"
                      startIcon={<AssignmentIcon />}
                      onClick={() => openAssessmentDialog('in_chapter', cIdx)}
                    >
                      Thêm Homework / Bài kiểm tra vào chương này
                    </Button>
                  </Box>
                ) : (
                  <Box>
                    {chapter.subsections.map((subsection, sIdx) => {
                      const isAssessment = subsection.kind === 'assessment' || Boolean(subsection.assessment_id) || Boolean(subsection.assessment_data);
                      return (
                      <Accordion key={`subsection-${cIdx}-${sIdx}`} sx={{ mb: 1, ml: 2, border: isAssessment ? '1px solid #ce93d8' : undefined }}>
                        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                          <Box sx={{ display: 'flex', alignItems: 'center', width: '100%', gap: 1 }}>
                            {isAssessment && <AssignmentIcon color="secondary" fontSize="small" />}
                            <Typography sx={{ flexGrow: 1 }} fontWeight={isAssessment ? 600 : 400}>
                              {subsection.title}
                            </Typography>
                            {isAssessment && (
                              <Chip
                                size="small"
                                color={subsection.is_time_limited ? 'warning' : 'secondary'}
                                label={`${subsection.assessment_format || 'Homework'} • ${
                                  subsection.is_time_limited
                                    ? `${subsection.default_time_limit_minutes || 0} phút`
                                    : 'Không tính giờ'
                                }`}
                              />
                            )}
                            <IconButton
                              size="small"
                              disabled={sIdx === 0}
                              title="Di chuyển lên"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveSubsection(cIdx, sIdx, -1);
                              }}
                            >
                              <ArrowUpwardIcon fontSize="small" />
                            </IconButton>
                            <IconButton
                              size="small"
                              disabled={sIdx === chapter.subsections.length - 1}
                              title="Di chuyển xuống"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMoveSubsection(cIdx, sIdx, 1);
                              }}
                            >
                              <ArrowDownwardIcon fontSize="small" />
                            </IconButton>
                            <IconButton 
                              size="small" 
                              onClick={(e) => {
                                e.stopPropagation();
                                handleEdit('subsection', { chapterIdx: cIdx, subIdx: sIdx }, subsection.title);
                              }}
                            >
                              <EditIcon fontSize="small" />
                            </IconButton>
                            {!isAssessment && (
                              <IconButton 
                                size="small" 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAdd('unit', { chapterIdx: cIdx, subIdx: sIdx });
                                }}
                              >
                                <AddIcon fontSize="small" />
                              </IconButton>
                            )}
                            <IconButton 
                              size="small" 
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDelete('subsection', { chapterIdx: cIdx, subIdx: sIdx });
                              }}
                            >
                              <DeleteIcon fontSize="small" />
                            </IconButton>
                          </Box>
                        </AccordionSummary>
                        <AccordionDetails>
                          {isAssessment ? (
                            <Box sx={{ p: 1, bgcolor: '#faf5ff', borderRadius: 1 }}>
                              <Typography variant="body2" fontWeight={600}>
                                Bài tập / Kiểm tra tích hợp từ mục Tạo đề thi
                              </Typography>
                              <Typography variant="caption" color="text.secondary" display="block">
                                Loại điểm: <strong>{subsection.assessment_format || 'Homework'}</strong> | Thời gian:{' '}
                                <strong>
                                  {subsection.is_time_limited
                                    ? `${subsection.default_time_limit_minutes || 0} phút (Timed Exam)`
                                    : 'Không giới hạn giờ'}
                                </strong>{' '}
                                | Nguồn:{' '}
                                {subsection.assessment_data ? 'File .hw.json đính kèm' : `Kho lưu tạm (${subsection.assessment_id})`}
                              </Typography>
                            </Box>
                          ) : subsection.units.length === 0 ? (
                            <Typography color="text.secondary" sx={{ textAlign: 'center', py: 2 }}>
                              Chưa có đơn vị học liệu nào. Hãy thêm đơn vị đầu tiên!
                            </Typography>
                          ) : (
                            <List dense>
                              {subsection.units.map((unit, uIdx) => (
                                <ListItem key={`unit-${cIdx}-${sIdx}-${uIdx}`}>
                                  <Box sx={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                                    {getUnitIcon(unit.type)}
                                    <ListItemText 
                                      primary={
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                          <span>{unit.title}</span>
                                          {unit.type && unit.type !== 'text' && (
                                            <Chip 
                                              label={getUnitTypeLabel(unit.type)} 
                                              size="small" 
                                              variant="outlined"
                                              color="primary"
                                            />
                                          )}
                                        </Box>
                                      }
                                      secondary={
                                        (unit.video_url || unit.quiz_file || (unit.type === 'video_quiz' && unit.content)) ? (
                                          <Box component="span" sx={{ display: 'block' }}>
                                            {unit.video_url && (
                                              <Typography variant="caption" color="text.secondary" display="block">
                                                Video URL: {unit.video_url}
                                              </Typography>
                                            )}
                                            {(unit.quiz_file || (unit.type === 'video_quiz' && unit.content)) && (
                                              <Typography variant="caption" color="text.secondary" display="block">
                                                Quiz file: {unit.quiz_file || unit.content}
                                              </Typography>
                                            )}
                                          </Box>
                                        ) : null
                                      }
                                    />
                                    <IconButton 
                                      size="small" 
                                      onClick={() => handleEdit('unit', { chapterIdx: cIdx, subIdx: sIdx, unitIdx: uIdx }, unit.title)}
                                    >
                                      <EditIcon fontSize="small" />
                                    </IconButton>
                                    <IconButton 
                                      size="small" 
                                      onClick={() => handleDelete('unit', { chapterIdx: cIdx, subIdx: sIdx, unitIdx: uIdx })}
                                    >
                                      <DeleteIcon fontSize="small" />
                                    </IconButton>
                                  </Box>
                                </ListItem>
                              ))}
                            </List>
                          )}
                        </AccordionDetails>
                      </Accordion>
                      );
                    })}
                    <Box sx={{ mt: 1.5, ml: 2 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        color="secondary"
                        startIcon={<AssignmentIcon />}
                        onClick={() => openAssessmentDialog('in_chapter', cIdx)}
                      >
                        + Thêm Homework / Bài kiểm tra vào chương này
                      </Button>
                    </Box>
                  </Box>
                )}
              </AccordionDetails>
            </Accordion>
          ))}
        </Box>
      )}

      {/* Edit Dialog */}
      <Dialog open={!!editDialog} onClose={() => setEditDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {editDialog?.mode === 'edit' ? 'Chỉnh sửa' : 'Thêm mới'} {
            editDialog?.type === 'chapter' ? 'Chương' : 
            editDialog?.type === 'subsection' ? 'Mục nhỏ' : 
            'Đơn vị học liệu'
          }
        </DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="Tiêu đề"
            fullWidth
            value={editDialog?.value || ''}
            onChange={e => setEditDialog(editDialog ? { ...editDialog, value: e.target.value } : null)}
            sx={{ mb: 2 }}
          />
          
          {editDialog?.type === 'unit' && (
            <>
              <FormControl fullWidth sx={{ mb: 2 }}>
                <InputLabel>Loại học liệu</InputLabel>
                <Select
                  value={editDialog.unitType || 'text'}
                  label="Loại học liệu"
                  onChange={(e) => setEditDialog(editDialog ? { ...editDialog, unitType: e.target.value as any } : null)}
                >
                  <MenuItem value="text">Text (Văn bản)</MenuItem>
                  <MenuItem value="video">Video</MenuItem>
                  <MenuItem value="pdf">PDF</MenuItem>
                  <MenuItem value="audio">Audio (.mp3)</MenuItem>
                  <MenuItem value="embed">Nhúng (GDrive / SharePoint / iframe)</MenuItem>
                  <MenuItem value="link">Liên kết ngoài (Link)</MenuItem>
                  <MenuItem value="docx">DOCX</MenuItem>
                  <MenuItem value="video_pdf">Video + PDF</MenuItem>
                  <MenuItem value="video_quiz">Video Quiz (In-Video)</MenuItem>
                </Select>
              </FormControl>
              
              {(editDialog.unitType === 'video' || editDialog.unitType === 'video_pdf') && (
                <Box sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Đường link video (tùy chọn):
                  </Typography>
                  <TextField
                    fullWidth
                    label="URL Video"
                    placeholder="https://example.com/video.mp4"
                    value={editDialog.videoUrl || ''}
                    onChange={(e) => setEditDialog(editDialog ? { ...editDialog, videoUrl: e.target.value } : null)}
                    helperText="Nhập đường link video từ cloud storage (YouTube, Vimeo, CDN, etc.)"
                    sx={{ mb: 2 }}
                  />
                </Box>
              )}

              {editDialog.unitType === 'embed' && (
                <Box sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Mã nhúng HTML (iframe) hoặc liên kết:
                  </Typography>
                  <TextField
                    fullWidth
                    multiline
                    rows={3}
                    label="Mã nhúng iframe hoặc URL"
                    placeholder='https://drive.google.com/file/d/.../view hoặc dán mã <iframe src="..."></iframe>'
                    value={editDialog.embedCode || ''}
                    onChange={(e) => setEditDialog(editDialog ? { ...editDialog, embedCode: e.target.value } : null)}
                    helperText="Dán link chia sẻ (Google Drive, Docs, SharePoint, Stream, YouTube...) hoặc mã <iframe>. Tự động tối ưu kích thước hiển thị (Google Drive 1200x640, SharePoint 900x640), hoặc bạn có thể tự chỉnh width/height trong iframe."
                    sx={{ mb: 2 }}
                  />
                </Box>
              )}

              {editDialog.unitType === 'link' && (
                <Box sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Đường link liên kết ngoài:
                  </Typography>
                  <TextField
                    fullWidth
                    label="URL liên kết ngoài"
                    placeholder="https://hust.edu.vn"
                    value={editDialog.linkUrl || ''}
                    onChange={(e) => setEditDialog(editDialog ? { ...editDialog, linkUrl: e.target.value } : null)}
                    helperText="Dán đường link website ngoài (báo chí, GitHub, website trường...). Người học sẽ mở liên kết trong tab mới."
                    sx={{ mb: 2 }}
                  />
                </Box>
              )}

              {editDialog.unitType === 'text' && (
                <Box sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Nội dung bài giảng văn bản:
                  </Typography>
                  <TextField
                    fullWidth
                    multiline
                    rows={4}
                    label="Văn bản hoặc mã HTML"
                    placeholder="Nhập nội dung bài học. Nếu nhập văn bản thường, hệ thống sẽ tự động định dạng thành các đoạn văn bản chuẩn."
                    value={editDialog.textContent || ''}
                    onChange={(e) => setEditDialog(editDialog ? { ...editDialog, textContent: e.target.value } : null)}
                    helperText="Có thể nhập văn bản thông thường (hệ thống tự động bọc thẻ <p>) hoặc mã HTML trực tiếp."
                    sx={{ mb: 2 }}
                  />
                </Box>
              )}
              
              {(editDialog.unitType === 'pdf' || editDialog.unitType === 'docx' || editDialog.unitType === 'audio') && (
                <Box sx={{ mb: 2 }}>
                  <input
                    type="file"
                    accept={
                      editDialog.unitType === 'pdf' ? '.pdf' :
                      editDialog.unitType === 'audio' ? '.mp3,audio/*' :
                      '.docx,.doc'
                    }
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setEditDialog(editDialog ? { ...editDialog, unitFile: file } : null);
                    }}
                    style={{ display: 'none' }}
                    id="unit-file-upload"
                  />
                  <label htmlFor="unit-file-upload">
                    <Button
                      variant="outlined"
                      component="span"
                      startIcon={<UploadIcon />}
                      fullWidth
                    >
                      {editDialog.unitFile ? editDialog.unitFile.name : `Chọn file ${editDialog.unitType?.toUpperCase()}`}
                    </Button>
                  </label>
                  {editDialog.unitFile && (
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                      Đã chọn: {editDialog.unitFile.name} ({(editDialog.unitFile.size / 1024 / 1024).toFixed(2)} MB)
                    </Typography>
                  )}
                </Box>
              )}
              
              {editDialog.unitType === 'video_pdf' && (
                <Box sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Tài liệu PDF đi kèm:
                  </Typography>
                  <input
                    type="file"
                    accept=".pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      setEditDialog(editDialog ? { ...editDialog, pdfFile: file } : null);
                    }}
                    style={{ display: 'none' }}
                    id="pdf-file-upload"
                  />
                  <label htmlFor="pdf-file-upload">
                    <Button
                      variant="outlined"
                      component="span"
                      startIcon={<UploadIcon />}
                      fullWidth
                    >
                      {editDialog.pdfFile ? editDialog.pdfFile.name : 'Chọn file PDF'}
                    </Button>
                  </label>
                  {editDialog.pdfFile && (
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                      Đã chọn: {editDialog.pdfFile.name} ({(editDialog.pdfFile.size / 1024 / 1024).toFixed(2)} MB)
                    </Typography>
                  )}
                </Box>
              )}

              {editDialog.unitType === 'video_quiz' && (
                <Box sx={{ mb: 2 }}>
                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    Đường link YouTube (bắt buộc):
                  </Typography>
                  <TextField
                    fullWidth
                    label="URL YouTube"
                    placeholder="https://www.youtube.com/watch?v=..."
                    value={editDialog.videoUrl || ''}
                    onChange={(e) => setEditDialog(editDialog ? { ...editDialog, videoUrl: e.target.value } : null)}
                    helperText="Nhập link video YouTube (ID 11 ký tự)"
                    sx={{ mb: 2 }}
                  />

                  <Typography variant="subtitle2" sx={{ mb: 1 }}>
                    File câu hỏi quiz (.txt):
                  </Typography>
                  <TextField
                    fullWidth
                    label="Tên file câu hỏi"
                    placeholder="video1_quiz.txt"
                    value={editDialog.quizFileName || ''}
                    onChange={(e) => setEditDialog(editDialog ? { ...editDialog, quizFileName: e.target.value } : null)}
                    helperText="Nhập tên file .txt chứa câu hỏi đã upload ở mục 2, hoặc chọn file bên dưới"
                    sx={{ mb: 1.5 }}
                  />
                  <input
                    type="file"
                    accept=".txt,text/plain"
                    onChange={(e) => {
                      const file = e.target.files?.[0] || null;
                      if (file) {
                        setEditDialog(editDialog ? { 
                          ...editDialog, 
                          unitFile: file,
                          quizFileName: file.name
                        } : null);
                      }
                    }}
                    style={{ display: 'none' }}
                    id="quiz-file-upload"
                  />
                  <label htmlFor="quiz-file-upload">
                    <Button
                      variant="outlined"
                      component="span"
                      startIcon={<UploadIcon />}
                      fullWidth
                    >
                      {editDialog.unitFile ? editDialog.unitFile.name : 'Chọn file câu hỏi .txt'}
                    </Button>
                  </label>
                  {editDialog.unitFile && (
                    <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                      Đã chọn: {editDialog.unitFile.name} ({(editDialog.unitFile.size / 1024).toFixed(2)} KB)
                    </Typography>
                  )}
                </Box>
              )}
            </>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditDialog(null)}>Hủy</Button>
          <Button onClick={handleDialogSave} variant="contained">Lưu</Button>
        </DialogActions>
      </Dialog>

      {/* Assessment Picker Dialog */}
      <Dialog open={!!assessmentDialog} onClose={() => setAssessmentDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>
          {assessmentDialog?.mode === 'new_final_chapter'
            ? 'Thêm Chương Kiểm tra cuối khóa'
            : 'Thêm Homework / Bài kiểm tra vào Chương'}
        </DialogTitle>
        <DialogContent>
          {assessmentDialog && (
            <Stack spacing={2} sx={{ mt: 1 }}>
              {assessmentDialog.mode === 'new_final_chapter' && (
                <TextField
                  label="Tên Chương"
                  fullWidth
                  value={assessmentDialog.chapterTitle}
                  onChange={(e) => setAssessmentDialog({ ...assessmentDialog, chapterTitle: e.target.value })}
                />
              )}

              <Box>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                  <Typography variant="subtitle2">
                    1. Chọn bài đã lưu tạm từ mục Tạo đề thi
                  </Typography>
                  {onRefreshAssessments && (
                    <Button
                      size="small"
                      startIcon={<RefreshIcon />}
                      onClick={onRefreshAssessments}
                    >
                      Làm mới
                    </Button>
                  )}
                </Box>
                <FormControl fullWidth size="small">
                  <InputLabel>Chọn Homework / Đề thi đã lưu</InputLabel>
                  <Select
                    value={assessmentDialog.selectedId}
                    label="Chọn Homework / Đề thi đã lưu"
                    onChange={(e) => {
                      const id = e.target.value as string;
                      const found = savedAssessments.find((a) => a.assessment_id === id);
                      setAssessmentDialog({
                        ...assessmentDialog,
                        selectedId: id,
                        uploadedSnapshot: null,
                        uploadedFileName: '',
                        subsectionTitle: found ? found.title : assessmentDialog.subsectionTitle,
                        error: '',
                      });
                    }}
                  >
                    {savedAssessments.length === 0 && (
                      <MenuItem value="" disabled>
                        Chưa có bài nào được lưu tạm ở mục Tạo đề thi
                      </MenuItem>
                    )}
                    {savedAssessments.map((item) => (
                      <MenuItem key={item.assessment_id} value={item.assessment_id}>
                        {item.title} ({item.format} •{' '}
                        {item.is_time_limited ? `${item.default_time_limit_minutes} phút` : 'Không tính giờ'})
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Box>

              <Divider>HOẶC</Divider>

              <Box>
                <Typography variant="subtitle2" sx={{ mb: 1 }}>
                  2. Tải lên file cấu hình (.hw.json) từ máy tính
                </Typography>
                <Button variant="outlined" component="label" startIcon={<UploadIcon />} fullWidth>
                  {assessmentDialog.uploadedFileName || 'Chọn file .hw.json / .json'}
                  <input
                    type="file"
                    hidden
                    accept=".json,.hw.json,application/json"
                    onChange={handleUploadAssessmentJson}
                  />
                </Button>
              </Box>

              <TextField
                label="Tên hiển thị bài kiểm tra (Subsection)"
                fullWidth
                value={assessmentDialog.subsectionTitle}
                onChange={(e) => setAssessmentDialog({ ...assessmentDialog, subsectionTitle: e.target.value })}
              />

              {assessmentDialog.error && (
                <Typography variant="body2" color="error">
                  {assessmentDialog.error}
                </Typography>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAssessmentDialog(null)}>Hủy</Button>
          <Button onClick={handleSaveAssessmentToTree} variant="contained" color="secondary">
            Gắn vào Khóa học
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}