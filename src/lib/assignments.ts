import { Assignment, AssignmentExamType, SchoolClass } from '../types';
import {
  db,
  doc,
  setDoc,
  getDocs,
  deleteDoc,
  collection,
  query,
  where,
  limit,
} from './firebase';

export const ASSIGNMENTS_COLLECTION = 'assignments';
const LOCAL_CACHE_KEY = 'sihadir_assignments_cache_v1';
const CACHE_TTL_MS = 60_000; // 60 detik cooldown untuk melindungi kuota baca Firestore

export const ASSIGNMENT_EXAM_TYPES: readonly AssignmentExamType[] = [
  'Ulangan Harian',
  'Ulangan Mid',
  'Ulangan Semester',
] as const;

export const DEFAULT_SUBJECT_SUGGESTIONS: readonly string[] = [
  'IPA',
  'IPS',
  'Matematika',
  'Bahasa Indonesia',
  'Bahasa Inggris',
  'PJOK',
  'PPKn',
  'PAI',
  'Seni Budaya',
  'Informatika',
  'Prakarya',
  'Bimbingan Konseling',
] as const;

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

let allAssignmentsCache: CacheEntry<Assignment[]> | null = null;
const classAssignmentsCache = new Map<string, CacheEntry<Assignment[]>>();

export function normalizeClassKey(value?: string): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

/**
 * Resolve canonical SchoolClass.id for a student using classId first,
 * falling back to normalized className matching so imported/legacy student
 * records still match Firestore array-contains queries cleanly.
 */
export function resolveStudentClassId(
  student: { classId?: string; className?: string } | null | undefined,
  classes: SchoolClass[]
): { classId: string; className: string } {
  if (!student) return { classId: '', className: '' };
  const rawClassId = String(student.classId || '').trim();
  const rawClassName = String(student.className || '').trim();

  if (classes.length > 0) {
    const byId = rawClassId ? classes.find((c) => c.id === rawClassId) : undefined;
    if (byId) {
      return { classId: byId.id, className: byId.name };
    }
    const targetKey = normalizeClassKey(rawClassName || rawClassId);
    if (targetKey) {
      const byName = classes.find((c) => normalizeClassKey(c.name) === targetKey);
      if (byName) {
        return { classId: byName.id, className: byName.name };
      }
    }
  }

  return { classId: rawClassId, className: rawClassName };
}

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl: string;
  isGoogleForm: boolean;
  error?: string;
}

/**
 * Validates that the input is a safe https:// URL (preventing javascript:, http:, data:, etc.)
 * and detects whether it points to a Google Form domain.
 */
export function validateHttpsFormUrl(rawUrl: string): UrlValidationResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      normalizedUrl: '',
      isGoogleForm: false,
      error: 'Link Google Form wajib diisi.',
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: trimmed,
      isGoogleForm: false,
      error: 'Link tidak boleh mengandung spasi.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      normalizedUrl: trimmed,
      isGoogleForm: false,
      error: 'Format URL tidak valid. Pastikan diawali dengan https://',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      normalizedUrl: trimmed,
      isGoogleForm: false,
      error: 'Link harus menggunakan protokol aman https://',
    };
  }

  if (!parsed.hostname || !parsed.hostname.includes('.')) {
    return {
      valid: false,
      normalizedUrl: trimmed,
      isGoogleForm: false,
      error: 'Domain link tidak valid.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isGoogleForm =
    host === 'forms.gle' ||
    host === 'forms.google.com' ||
    (host === 'docs.google.com' && parsed.pathname.toLowerCase().includes('/forms'));

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    isGoogleForm,
  };
}

export function getSafeExternalHref(url?: string): string | null {
  if (!url) return null;
  const check = validateHttpsFormUrl(url);
  return check.valid ? check.normalizedUrl : null;
}

/**
 * Generates an ISO-8601 timestamp string pinned to WITA (Asia/Makassar, UTC+08:00).
 */
export function formatWitaIsoTimestamp(date: Date = new Date()): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
    const hour = get('hour') === '24' ? '00' : get('hour');
    return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}:${get('second')}+08:00`;
  } catch {
    return date.toISOString();
  }
}

export function formatWitaDisplayDate(isoString?: string): string {
  if (!isoString) return '-';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return isoString;
  try {
    return (
      parsed.toLocaleString('id-ID', {
        timeZone: 'Asia/Makassar',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }) + ' WITA'
    );
  } catch {
    return isoString;
  }
}

function readLocalAssignmentsCache(): Assignment[] {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalAssignmentsCache(items: Assignment[]): void {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(items));
  } catch {
    // Abaikan jika storage penuh
  }
}

function sortAssignmentsNewest(items: Assignment[]): Assignment[] {
  return [...items].sort((a, b) => {
    const timeA = a.updatedAt || Date.parse(a.createdAt || '') || 0;
    const timeB = b.updatedAt || Date.parse(b.createdAt || '') || 0;
    return timeB - timeA;
  });
}

function normalizeDocToAssignment(id: string, data: Record<string, any>): Assignment | null {
  if (!data || typeof data.subject !== 'string' || typeof data.formUrl !== 'string') {
    return null;
  }
  const examType: AssignmentExamType = ASSIGNMENT_EXAM_TYPES.includes(data.examType)
    ? data.examType
    : 'Ulangan Harian';
  const classIds = Array.isArray(data.classIds)
    ? data.classIds.map((c: any) => String(c || '').trim()).filter(Boolean)
    : [];
  const classNames = Array.isArray(data.classNames)
    ? data.classNames.map((c: any) => String(c || '').trim()).filter(Boolean)
    : undefined;

  return {
    id: String(data.id || id),
    subject: data.subject.trim(),
    examType,
    classIds,
    classNames,
    formUrl: data.formUrl.trim(),
    createdBy: String(data.createdBy || 'Guru'),
    createdByUid: data.createdByUid ? String(data.createdByUid) : undefined,
    createdByRole: data.createdByRole === 'ADMIN' || data.createdByRole === 'TEACHER' ? data.createdByRole : undefined,
    createdAt: String(data.createdAt || ''),
    updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Date.parse(String(data.createdAt || '')) || 0,
  };
}

export function clearAssignmentsMemoryCache(): void {
  allAssignmentsCache = null;
  classAssignmentsCache.clear();
}

/**
 * On-demand fetch of all assignments for Admin & Guru (Halaman Tugas).
 * Uses a single bounded getDocs query (limit 200) with a 60s session cache
 * and zero background listeners to preserve Firestore read quota.
 */
export async function fetchAllAssignments(options?: { force?: boolean }): Promise<Assignment[]> {
  const now = Date.now();
  if (!options?.force && allAssignmentsCache && now - allAssignmentsCache.fetchedAt < CACHE_TTL_MS) {
    return allAssignmentsCache.data;
  }

  try {
    const q = query(collection(db, ASSIGNMENTS_COLLECTION), limit(200));
    const snap = await getDocs(q);
    const list: Assignment[] = [];
    snap.forEach((docSnap) => {
      const normalized = normalizeDocToAssignment(docSnap.id, docSnap.data());
      if (normalized) list.push(normalized);
    });

    const sorted = sortAssignmentsNewest(list);
    allAssignmentsCache = { data: sorted, fetchedAt: now };
    writeLocalAssignmentsCache(sorted);
    return sorted;
  } catch (error) {
    console.warn('[SiHadir Assignments] Gagal memuat daftar tugas dari Firestore, memakai cache lokal:', error);
    const cached = allAssignmentsCache?.data || readLocalAssignmentsCache();
    return sortAssignmentsNewest(cached);
  }
}

/**
 * Scoped on-demand fetch for Orang Tua (Parent) Pilihan view.
 * Queries Firestore strictly by student's classId using array-contains
 * so parents only read assignments relevant to their child's class.
 */
export async function fetchAssignmentsForClass(
  classId: string,
  className?: string,
  options?: { force?: boolean }
): Promise<Assignment[]> {
  const trimmedClassId = String(classId || '').trim();
  const trimmedClassName = String(className || '').trim();
  const cacheKey = trimmedClassId || normalizeClassKey(trimmedClassName);

  if (!cacheKey) return [];

  const now = Date.now();
  const existingCache = classAssignmentsCache.get(cacheKey);
  if (!options?.force && existingCache && now - existingCache.fetchedAt < CACHE_TTL_MS) {
    return existingCache.data;
  }

  const resultMap = new Map<string, Assignment>();

  try {
    if (trimmedClassId) {
      const qById = query(
        collection(db, ASSIGNMENTS_COLLECTION),
        where('classIds', 'array-contains', trimmedClassId),
        limit(50)
      );
      const snapById = await getDocs(qById);
      snapById.forEach((docSnap) => {
        const normalized = normalizeDocToAssignment(docSnap.id, docSnap.data());
        if (normalized) resultMap.set(normalized.id, normalized);
      });
    }

    // Fallback scoped query by className only if classId lookup found nothing and className exists
    if (resultMap.size === 0 && trimmedClassName) {
      const qByName = query(
        collection(db, ASSIGNMENTS_COLLECTION),
        where('classNames', 'array-contains', trimmedClassName),
        limit(50)
      );
      const snapByName = await getDocs(qByName);
      snapByName.forEach((docSnap) => {
        const normalized = normalizeDocToAssignment(docSnap.id, docSnap.data());
        if (normalized) resultMap.set(normalized.id, normalized);
      });
    }

    const sorted = sortAssignmentsNewest(Array.from(resultMap.values()));
    classAssignmentsCache.set(cacheKey, { data: sorted, fetchedAt: now });
    return sorted;
  } catch (error) {
    console.warn('[SiHadir Assignments] Gagal memuat tugas kelas dari Firestore, memakai cache lokal:', error);
    const localAll = allAssignmentsCache?.data || readLocalAssignmentsCache();
    const targetNameKey = normalizeClassKey(trimmedClassName);
    const filtered = localAll.filter((item) => {
      const byId = trimmedClassId && item.classIds.includes(trimmedClassId);
      const byName =
        targetNameKey &&
        Array.isArray(item.classNames) &&
        item.classNames.some((n) => normalizeClassKey(n) === targetNameKey);
      return Boolean(byId || byName);
    });
    return sortAssignmentsNewest(filtered);
  }
}

export interface SaveAssignmentInput {
  id?: string;
  subject: string;
  examType: AssignmentExamType;
  classIds: string[];
  classNames?: string[];
  formUrl: string;
  createdBy: string;
  createdByUid?: string;
  createdByRole: 'ADMIN' | 'TEACHER';
  createdAt?: string;
}

/**
 * Creates or updates a single Assignment document in Firestore (1 write).
 */
export async function saveAssignmentToCloud(input: SaveAssignmentInput): Promise<Assignment> {
  const cleanSubject = String(input.subject || '').trim();
  if (!cleanSubject) {
    throw new Error('Mata pelajaran wajib diisi.');
  }

  if (!ASSIGNMENT_EXAM_TYPES.includes(input.examType)) {
    throw new Error('Jenis ujian tidak valid.');
  }

  const uniqueClassIds = Array.from(
    new Set((input.classIds || []).map((c) => String(c || '').trim()).filter(Boolean))
  );
  if (uniqueClassIds.length === 0) {
    throw new Error('Pilih minimal satu kelas untuk tugas ini.');
  }

  const urlCheck = validateHttpsFormUrl(input.formUrl);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error || 'Link Google Form harus berupa URL https:// yang valid.');
  }

  const id =
    input.id && /^[a-zA-Z0-9_-]+$/.test(input.id)
      ? input.id
      : `asg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const nowMs = Date.now();
  const createdAt = input.createdAt || formatWitaIsoTimestamp(new Date(nowMs));
  const uniqueClassNames = Array.from(
    new Set((input.classNames || []).map((c) => String(c || '').trim()).filter(Boolean))
  );

  const assignment: Assignment = {
    id,
    subject: cleanSubject,
    examType: input.examType,
    classIds: uniqueClassIds,
    ...(uniqueClassNames.length > 0 ? { classNames: uniqueClassNames } : {}),
    formUrl: urlCheck.normalizedUrl,
    createdBy: String(input.createdBy || 'Guru').trim().slice(0, 160),
    ...(input.createdByUid ? { createdByUid: String(input.createdByUid).slice(0, 128) } : {}),
    createdByRole: input.createdByRole,
    createdAt,
    updatedAt: nowMs,
  };

  await setDoc(doc(db, ASSIGNMENTS_COLLECTION, id), assignment);

  // Update in-memory and local cache cleanly without issuing an extra read
  const current = allAssignmentsCache?.data || readLocalAssignmentsCache();
  const next = sortAssignmentsNewest([assignment, ...current.filter((item) => item.id !== id)]);
  allAssignmentsCache = { data: next, fetchedAt: nowMs };
  writeLocalAssignmentsCache(next);
  classAssignmentsCache.clear();

  return assignment;
}

/**
 * Deletes an Assignment document from Firestore (1 delete).
 */
export async function deleteAssignmentFromCloud(assignmentId: string): Promise<void> {
  const cleanId = String(assignmentId || '').trim();
  if (!cleanId) throw new Error('ID tugas tidak valid.');

  await deleteDoc(doc(db, ASSIGNMENTS_COLLECTION, cleanId));

  const current = allAssignmentsCache?.data || readLocalAssignmentsCache();
  const next = current.filter((item) => item.id !== cleanId);
  allAssignmentsCache = { data: next, fetchedAt: Date.now() };
  writeLocalAssignmentsCache(next);
  classAssignmentsCache.clear();
}
