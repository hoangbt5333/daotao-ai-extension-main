"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { OutlineData } from "../components/EditableOutlineTree";

export interface CourseWorkspaceState {
  activeStep: number;
  outline: OutlineData;
  questions: any[];
  tarFile: string | null;
  conversionLog: string;
  exportFilename: string;
  pdfFiles: File[];
  mappingStatus: string;
  excelFile: File | null;
  excelRows: any[];
  excelWarnings: string[];
  excelOutlinePreview: OutlineData | null;
  mappedFileNames: string[];
  unmatchedFiles: string[];
  courseOrg: string;
  courseCode: string;
  courseRun: string;
  gradingWeights: Record<string, number>;
}

export interface ExamWorkspaceState {
  activeStep: number;
  libraries: any[];
  selectedLibraryId: string;
  examName: string;
  chapterName: string;
  chapterHidden: boolean;
  org: string;
  courseCode: string;
  run: string;
  graded: boolean;
  examFormat: string;
  startVn: string;
  dueVn: string;
  hideAfterDue: boolean;
  isTimeLimited: boolean;
  timeLimitMinutes: number;
  isLockedSession: boolean;
  lockedDelayTime: number;
  enableQuizNav: boolean;
  enableExamResult: boolean;
  publishOnImport: boolean;
  units: any[];
  tarFileUrl: string | null;
  savedDraftSuccess: {
    message: string;
    snapshot: Record<string, unknown>;
  } | null;
}

export type QuestionBankParseMode =
  | "llm"
  | "custom_single"
  | "multiple_select"
  | "text_input"
  | "numerical"
  | "dropdown";

export interface QuestionBankWorkspaceState {
  activeStep: number;
  questionPrefix: string;
  questionsText: string;
  userTags: string[];
  tagsExplanation: string;
  processedQuestions: any[];
  libraryName: string;
  tarFile: string | null;
  org: string;
  libraryCode: string;
  parseMode: QuestionBankParseMode;
  userFormat: string;
  totalQuestions: number;
  partialCreditMethod: "none" | "halves" | "EDC";
}

const DEFAULT_COURSE_STATE: CourseWorkspaceState = {
  activeStep: 0,
  outline: { outline: [] },
  questions: [],
  tarFile: null,
  conversionLog: "",
  exportFilename: "course_export",
  pdfFiles: [],
  mappingStatus: "",
  excelFile: null,
  excelRows: [],
  excelWarnings: [],
  excelOutlinePreview: null,
  mappedFileNames: [],
  unmatchedFiles: [],
  courseOrg: "SoDiTEC",
  courseCode: "TDC01",
  courseRun: "2024-May",
  gradingWeights: {},
};

export const createDefaultExamState = (): ExamWorkspaceState => ({
  activeStep: 0,
  libraries: [],
  selectedLibraryId: "",
  examName: "Đề thi giữa kỳ",
  chapterName: "Thi giữa kỳ",
  chapterHidden: false,
  org: "SoDiTEC",
  courseCode: "EXAM01",
  run: "2026",
  graded: true,
  examFormat: "Midterm Exam",
  startVn: "",
  dueVn: "",
  hideAfterDue: true,
  isTimeLimited: true,
  timeLimitMinutes: 90,
  isLockedSession: false,
  lockedDelayTime: 5,
  enableQuizNav: true,
  enableExamResult: false,
  publishOnImport: false,
  units: [
    {
      id: "default_unit_1",
      title: "Phần 1",
      visible_to_staff_only: false,
      blocks: [],
    },
  ],
  tarFileUrl: null,
  savedDraftSuccess: null,
});

const DEFAULT_QB_STATE: QuestionBankWorkspaceState = {
  activeStep: 0,
  questionPrefix: "",
  questionsText: "",
  userTags: [],
  tagsExplanation: "",
  processedQuestions: [],
  libraryName: "Question Bank",
  tarFile: null,
  org: "SoDiTEC",
  libraryCode: "2025-2",
  parseMode: "custom_single",
  userFormat: "",
  totalQuestions: 0,
  partialCreditMethod: "none",
};

const STORAGE_KEYS = {
  COURSE: "daotao_workspace_course_v1",
  EXAM: "daotao_workspace_exam_v1",
  QB: "daotao_workspace_qb_v1",
};

function usePersistedSlice<T extends object>(
  storageKey: string,
  defaultFactory: () => T,
  serializeForStorage?: (state: T) => unknown
) {
  const [state, setState] = useState<T>(defaultFactory);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          setState((prev) => ({ ...prev, ...parsed }));
        }
      }
    } catch {
      // Ignore invalid or inaccessible localStorage
    } finally {
      setHydrated(true);
    }
  }, [storageKey]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      const payload = serializeForStorage ? serializeForStorage(state) : state;
      window.localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Ignore quota exceeded or storage disabled
    }
  }, [hydrated, serializeForStorage, state, storageKey]);

  const reset = useCallback(() => {
    setState(defaultFactory());
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
  }, [defaultFactory, storageKey]);

  return [state, setState, reset] as const;
}

interface WorkspaceContextValue {
  courseState: CourseWorkspaceState;
  setCourseState: React.Dispatch<React.SetStateAction<CourseWorkspaceState>>;
  resetCourseState: () => void;

  examState: ExamWorkspaceState;
  setExamState: React.Dispatch<React.SetStateAction<ExamWorkspaceState>>;
  resetExamState: () => void;

  qbState: QuestionBankWorkspaceState;
  setQbState: React.Dispatch<React.SetStateAction<QuestionBankWorkspaceState>>;
  resetQbState: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

const serializeCourseState = (s: CourseWorkspaceState) => {
  // File objects cannot be JSON-serialized; keep them in Context memory only
  const { pdfFiles: _pdf, excelFile: _excel, ...rest } = s;
  return rest;
};

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [courseState, setCourseState, resetCourseState] = usePersistedSlice(
    STORAGE_KEYS.COURSE,
    () => DEFAULT_COURSE_STATE,
    serializeCourseState
  );
  const [examState, setExamState, resetExamState] = usePersistedSlice(
    STORAGE_KEYS.EXAM,
    createDefaultExamState
  );
  const [qbState, setQbState, resetQbState] = usePersistedSlice(
    STORAGE_KEYS.QB,
    () => DEFAULT_QB_STATE
  );

  return (
    <WorkspaceContext.Provider
      value={{
        courseState,
        setCourseState,
        resetCourseState,
        examState,
        setExamState,
        resetExamState,
        qbState,
        setQbState,
        resetQbState,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return ctx;
}
