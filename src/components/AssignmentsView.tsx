import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Assignment,
  AssignmentExamType,
  SchoolClass,
  SchoolProfile,
  Teacher,
  UserRole,
  UserSession,
} from '../types';
import {
  ASSIGNMENT_EXAM_TYPES,
  DEFAULT_SUBJECT_SUGGESTIONS,
  deleteAssignmentFromCloud,
  fetchAllAssignments,
  formatWitaDisplayDate,
  getSafeExternalHref,
  saveAssignmentToCloud,
  validateHttpsFormUrl,
} from '../lib/assignments';
import {
  ClipboardList,
  Plus,
  RefreshCw,
  ExternalLink,
  Trash2,
  Edit3,
  Search,
  Filter,
  CheckCircle2,
  AlertCircle,
  Link as LinkIcon,
  Calendar,
  User,
  BookOpen,
  X,
  Copy,
  Check,
  ShieldAlert,
  GraduationCap,
} from 'lucide-react';

interface AssignmentsViewProps {
  classes: SchoolClass[];
  currentRole: UserRole;
  userSession?: UserSession | null;
  currentTeacher?: Teacher | null;
  schoolProfile?: SchoolProfile;
}

const getExamTypeBadgeClasses = (examType: AssignmentExamType): string => {
  switch (examType) {
    case 'Ulangan Harian':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Ulangan Mid':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'Ulangan Semester':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
};

export const AssignmentsView: React.FC<AssignmentsViewProps> = ({
  classes,
  currentRole,
  userSession,
  currentTeacher,
  schoolProfile,
}) => {
  const isAuthorized = currentRole === 'ADMIN' || currentRole === 'TEACHER';

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterClassId, setFilterClassId] = useState<string>('ALL');
  const [filterExamType, setFilterExamType] = useState<string>('ALL');

  // Form Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingCreatedAt, setEditingCreatedAt] = useState<string | undefined>(undefined);
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [subject, setSubject] = useState<string>('');
  const [examType, setExamType] = useState<AssignmentExamType>('Ulangan Harian');
  const [formUrl, setFormUrl] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  // Inline Delete & Copy States
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sortedClasses = useMemo(() => {
    return [...classes].sort((a, b) =>
      String(a.name || '').localeCompare(String(b.name || ''), 'id', { numeric: true })
    );
  }, [classes]);

  const classMap = useMemo(() => {
    const map = new Map<string, SchoolClass>();
    classes.forEach((c) => map.set(c.id, c));
    return map;
  }, [classes]);

  const subjectSuggestions = useMemo(() => {
    const list: string[] = [];
    if (currentTeacher?.subject1) list.push(currentTeacher.subject1.trim());
    if (currentTeacher?.subject2) list.push(currentTeacher.subject2.trim());
    if (Array.isArray(schoolProfile?.subjects)) {
      schoolProfile.subjects.forEach((s) => {
        if (s && s.trim()) list.push(s.trim());
      });
    }
    DEFAULT_SUBJECT_SUGGESTIONS.forEach((s) => list.push(s));
    const seen = new Set<string>();
    return list.filter((item) => {
      const key = item.toLowerCase();
      if (!item || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [currentTeacher, schoolProfile]);

  const gradeGroups = useMemo(() => {
    const groups = new Map<string, SchoolClass[]>();
    sortedClasses.forEach((cls) => {
      const gradeKey = String(cls.grade || cls.name.match(/^\d+/)?.[0] || 'Lainnya').trim();
      const existing = groups.get(gradeKey) || [];
      existing.push(cls);
      groups.set(gradeKey, existing);
    });
    return Array.from(groups.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], 'id', { numeric: true })
    );
  }, [sortedClasses]);

  const loadAssignments = useCallback(async (force: boolean = false) => {
    if (force) setIsRefreshing(true);
    else setIsLoading(true);
    setErrorBanner(null);

    try {
      const data = await fetchAllAssignments({ force });
      setAssignments(data);
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal memuat daftar tugas dari Firestore.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (isAuthorized) {
      loadAssignments(false);
    }
  }, [isAuthorized, loadAssignments]);

  useEffect(() => {
    if (!successBanner) return;
    const timer = setTimeout(() => setSuccessBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [successBanner]);

  const openCreateModal = () => {
    setEditingId(null);
    setEditingCreatedAt(undefined);
    setSelectedClassIds(
      currentTeacher?.homeroomClassId && classMap.has(currentTeacher.homeroomClassId)
        ? [currentTeacher.homeroomClassId]
        : []
    );
    setSubject(currentTeacher?.subject1 || '');
    setExamType('Ulangan Harian');
    setFormUrl('');
    setFormError(null);
    setIsModalOpen(true);
  };

  const openEditModal = (item: Assignment) => {
    setEditingId(item.id);
    setEditingCreatedAt(item.createdAt);
    setSelectedClassIds(item.classIds || []);
    setSubject(item.subject || '');
    setExamType(item.examType || 'Ulangan Harian');
    setFormUrl(item.formUrl || '');
    setFormError(null);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    if (isSaving) return;
    setIsModalOpen(false);
    setFormError(null);
  };

  const toggleClassId = (classId: string) => {
    setSelectedClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId]
    );
  };

  const toggleGradeClasses = (gradeClasses: SchoolClass[]) => {
    const ids = gradeClasses.map((c) => c.id);
    const allSelected = ids.every((id) => selectedClassIds.includes(id));
    if (allSelected) {
      setSelectedClassIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedClassIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleSelectAllClasses = () => {
    setSelectedClassIds(sortedClasses.map((c) => c.id));
  };

  const handleClearAllClasses = () => {
    setSelectedClassIds([]);
  };

  const liveUrlValidation = useMemo(() => {
    if (!formUrl.trim()) return null;
    return validateHttpsFormUrl(formUrl);
  }, [formUrl]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (selectedClassIds.length === 0) {
      setFormError('Pilih minimal satu kelas pada daftar centang kelas.');
      return;
    }

    const cleanSubject = subject.trim();
    if (!cleanSubject) {
      setFormError('Mata pelajaran wajib diisi.');
      return;
    }

    const urlCheck = validateHttpsFormUrl(formUrl);
    if (!urlCheck.valid) {
      setFormError(urlCheck.error || 'Link Google Form harus berupa URL https:// yang valid.');
      return;
    }

    setIsSaving(true);
    try {
      const selectedNames = selectedClassIds
        .map((id) => classMap.get(id)?.name)
        .filter((name): name is string => Boolean(name));

      const creatorName =
        currentTeacher?.name ||
        userSession?.displayName ||
        (currentRole === 'ADMIN' ? 'Admin Sekolah' : 'Guru');

      const saved = await saveAssignmentToCloud({
        id: editingId || undefined,
        subject: cleanSubject,
        examType,
        classIds: selectedClassIds,
        classNames: selectedNames,
        formUrl: urlCheck.normalizedUrl,
        createdBy: creatorName,
        createdByUid: userSession?.teacherId || userSession?.nipOrNisn || userSession?.username,
        createdByRole: currentRole === 'ADMIN' ? 'ADMIN' : 'TEACHER',
        createdAt: editingCreatedAt,
      });

      setAssignments((prev) => {
        const next = [saved, ...prev.filter((item) => item.id !== saved.id)];
        return next.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      });
      setIsModalOpen(false);
      setSuccessBanner(
        editingId
          ? `Tugas "${saved.subject} — ${saved.examType}" berhasil diperbarui.`
          : `Tugas "${saved.subject} — ${saved.examType}" berhasil disimpan untuk ${saved.classIds.length} kelas.`
      );
    } catch (err: any) {
      setFormError(
        err?.message || 'Gagal menyimpan tugas ke Cloud Firestore. Periksa koneksi internet Anda.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (assignmentId: string) => {
    setDeletingId(assignmentId);
    setErrorBanner(null);
    try {
      await deleteAssignmentFromCloud(assignmentId);
      setAssignments((prev) => prev.filter((item) => item.id !== assignmentId));
      setConfirmDeleteId(null);
      setSuccessBanner('Tugas berhasil dihapus.');
    } catch (err: any) {
      setErrorBanner(err?.message || 'Gagal menghapus tugas dari Firestore.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // Clipboard API tidak tersedia
    }
  };

  const filteredAssignments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assignments.filter((item) => {
      if (filterClassId !== 'ALL' && !item.classIds.includes(filterClassId)) {
        return false;
      }
      if (filterExamType !== 'ALL' && item.examType !== filterExamType) {
        return false;
      }
      if (q) {
        const classLabels = item.classIds
          .map((id) => classMap.get(id)?.name || id)
          .concat(item.classNames || [])
          .join(' ')
          .toLowerCase();
        const haystack = `${item.subject} ${item.examType} ${item.createdBy} ${classLabels}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [assignments, filterClassId, filterExamType, searchQuery, classMap]);

  if (!isAuthorized) {
    return (
      <div className="bg-white rounded-3xl border border-slate-200 p-8 text-center shadow-sm">
        <ShieldAlert className="w-10 h-10 text-rose-500 mx-auto mb-3" />
        <h2 className="text-base font-black text-slate-900">Akses Terbatas</h2>
        <p className="text-xs text-slate-500 mt-1">
          Halaman pengelolaan Tugas hanya tersedia untuk Admin dan Guru.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-20 lg:pb-8">
      {/* Header Banner */}
      <div className="bg-gradient-to-br from-indigo-700 via-indigo-800 to-slate-900 rounded-3xl p-5 sm:p-6 text-white shadow-lg border border-indigo-600/40">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0 shadow-inner">
              <ClipboardList className="w-6 h-6 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                  Halaman Tugas
                </h1>
                <span className="bg-white/15 text-indigo-100 text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-white/20">
                  {assignments.length} Tugas Aktif
                </span>
              </div>
              <p className="text-xs sm:text-sm text-indigo-100/90 mt-1">
                Kelola link Google Form Ulangan Harian, Mid, dan Semester agar langsung tampil di menu Pilihan Orang Tua sesuai kelas siswa.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => loadAssignments(true)}
              disabled={isRefreshing || isLoading}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold border border-white/20 transition-all cursor-pointer active:scale-95 disabled:opacity-60"
              title="Muat ulang daftar tugas dari Cloud Firestore"
            >
              <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
              <span>{isRefreshing ? 'Memuat...' : 'Segarkan'}</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-black shadow-md shadow-amber-500/20 transition-all cursor-pointer active:scale-95"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>Tambah Tugas</span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banners */}
      {successBanner && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{successBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessBanner(null)}
            className="text-emerald-600 hover:text-emerald-800 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl px-4 py-3 text-xs font-bold flex items-center justify-between gap-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-600 hover:text-rose-800 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white rounded-3xl border border-slate-200/90 p-4 shadow-xs">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari mata pelajaran, pembuat, atau kelas..."
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all"
            />
          </div>

          <div className="md:col-span-4 relative">
            <Filter className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white cursor-pointer"
            >
              <option value="ALL">Semua Kelas ({sortedClasses.length})</option>
              {sortedClasses.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  Kelas {cls.name}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <select
              value={filterExamType}
              onChange={(e) => setFilterExamType(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white cursor-pointer"
            >
              <option value="ALL">Semua Jenis Ujian</option>
              {ASSIGNMENT_EXAM_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Assignments List */}
      {isLoading ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center shadow-xs">
          <div className="w-8 h-8 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs font-bold text-slate-700">Memuat data tugas dari Cloud Firestore...</p>
        </div>
      ) : filteredAssignments.length === 0 ? (
        <div className="bg-white rounded-3xl border border-dashed border-slate-300 p-10 text-center shadow-2xs">
          <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3">
            <ClipboardList className="w-7 h-7" />
          </div>
          <h3 className="text-sm font-black text-slate-900">
            {assignments.length === 0
              ? 'Belum Ada Tugas Tersimpan'
              : 'Tidak Ada Tugas Sesuai Filter'}
          </h3>
          <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
            {assignments.length === 0
              ? 'Klik tombol "Tambah Tugas" untuk membuat tugas baru beserta link Google Form untuk satu atau beberapa kelas.'
              : 'Coba ubah kata kunci pencarian atau reset filter kelas dan jenis ujian.'}
          </p>
          {assignments.length === 0 && (
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Tugas Pertama</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredAssignments.map((item) => {
            const safeHref = getSafeExternalHref(item.formUrl);
            const resolvedClassLabels = item.classIds.map(
              (cid, idx) => classMap.get(cid)?.name || item.classNames?.[idx] || cid
            );

            return (
              <div
                key={item.id}
                className="bg-white rounded-3xl border border-slate-200/90 p-5 shadow-xs hover:shadow-md hover:border-indigo-200 transition-all flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  {/* Top Row: Subject + Exam Type Badge */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-lg text-[10px] font-extrabold border ${getExamTypeBadgeClasses(
                          item.examType
                        )}`}
                      >
                        {item.examType}
                      </span>
                      <h3 className="text-base font-black text-slate-900 mt-1.5 leading-snug break-words">
                        {item.subject}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        className="p-2 rounded-xl text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
                        title="Edit Tugas"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDeleteId((curr) => (curr === item.id ? null : item.id))
                        }
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="Hapus Tugas"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Inline Delete Confirmation */}
                  {confirmDeleteId === item.id && (
                    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-rose-800">
                        Hapus tugas ini?
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={deletingId === item.id}
                          className="px-2.5 py-1 rounded-xl bg-white border border-slate-200 text-slate-600 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item.id)}
                          disabled={deletingId === item.id}
                          className="px-2.5 py-1 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                        >
                          {deletingId === item.id ? 'Menghapus...' : 'Ya, Hapus'}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Selected Classes */}
                  <div>
                    <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-1.5 flex items-center gap-1">
                      <GraduationCap className="w-3.5 h-3.5 text-indigo-500" />
                      Kelas Terpilih ({resolvedClassLabels.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {resolvedClassLabels.map((label, idx) => (
                        <span
                          key={`${item.id}_cls_${idx}`}
                          className="px-2.5 py-0.5 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold"
                        >
                          {label}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* Google Form URL Box */}
                  <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/80 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                        <LinkIcon className="w-3 h-3 text-indigo-500" />
                        Link Google Form
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopyUrl(item.id, item.formUrl)}
                        className="text-[10px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span className="text-emerald-600">Disalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-600 font-mono truncate" title={item.formUrl}>
                      {item.formUrl}
                    </p>
                  </div>
                </div>

                {/* Footer: Creator, Date & Open Form Action */}
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1 font-semibold truncate">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{item.createdBy}</span>
                    </span>
                    <span className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                      <Calendar className="w-3 h-3 text-slate-400" />
                      {formatWitaDisplayDate(item.createdAt)}
                    </span>
                  </div>

                  {safeHref ? (
                    <a
                      href={safeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-2xl bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 hover:border-indigo-600 text-xs font-extrabold transition-all"
                    >
                      <span>Buka Google Form</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  ) : (
                    <div className="text-[11px] text-rose-600 font-bold text-center py-2 bg-rose-50 rounded-xl border border-rose-200">
                      Link URL tidak valid
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL TAMBAH / EDIT TUGAS */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          onClick={closeModal}
        >
          <div
            className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl border border-slate-200 overflow-hidden my-auto max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-indigo-700 to-indigo-800 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center">
                  <ClipboardList className="w-5 h-5 text-amber-300" />
                </div>
                <div>
                  <h2 className="text-base font-black leading-tight">
                    {editingId ? 'Edit Tugas' : 'Tambah Tugas Baru'}
                  </h2>
                  <p className="text-[11px] text-indigo-100">
                    Pilih kelas tujuan, mata pelajaran, jenis ujian, dan link Google Form.
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-modal-close="true"
                aria-label="Tutup"
                onClick={closeModal}
                disabled={isSaving}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form Body */}
            <form onSubmit={handleSave} className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {formError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl px-4 py-3 text-xs font-bold flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              {/* 1. PILIHAN CENTANG KELAS */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <span>1. Pilihan Centang Kelas</span>
                    <span className="text-rose-500">*</span>
                    <span className="bg-indigo-100 text-indigo-700 text-[10px] font-extrabold px-2 py-0.5 rounded-full">
                      {selectedClassIds.length} dipilih
                    </span>
                  </label>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    {gradeGroups.length > 1 &&
                      gradeGroups.map(([grade, gradeClasses]) => {
                        const allChecked = gradeClasses.every((c) =>
                          selectedClassIds.includes(c.id)
                        );
                        return (
                          <button
                            key={grade}
                            type="button"
                            onClick={() => toggleGradeClasses(gradeClasses)}
                            className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                              allChecked
                                ? 'bg-indigo-600 text-white border-indigo-600'
                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700'
                            }`}
                          >
                            Kls {grade}
                          </button>
                        );
                      })}
                    <button
                      type="button"
                      onClick={handleSelectAllClasses}
                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 cursor-pointer"
                    >
                      Pilih Semua
                    </button>
                    {selectedClassIds.length > 0 && (
                      <button
                        type="button"
                        onClick={handleClearAllClasses}
                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {sortedClasses.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                    Belum ada data kelas. Tambahkan kelas terlebih dahulu di menu Kelola Data Kelas.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 max-h-44 overflow-y-auto p-2.5 bg-slate-50 rounded-2xl border border-slate-200">
                    {sortedClasses.map((cls) => {
                      const checked = selectedClassIds.includes(cls.id);
                      return (
                        <label
                          key={cls.id}
                          className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-xs font-bold cursor-pointer transition-all select-none ${
                            checked
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleClassId(cls.id)}
                            className="w-3.5 h-3.5 accent-amber-400 rounded cursor-pointer shrink-0"
                          />
                          <span className="truncate">{cls.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. MATA PELAJARAN */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                  <span>2. Mata Pelajaran</span>
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  maxLength={120}
                  placeholder="Contoh: IPA, PJOK, Matematika, Bahasa Indonesia..."
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white transition-all"
                  required
                />
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {subjectSuggestions.slice(0, 10).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setSubject(item)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                        subject.trim().toLowerCase() === item.toLowerCase()
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-indigo-300 hover:text-indigo-700'
                      }`}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. JENIS UJIAN */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <span>3. Jenis Ujian</span>
                  <span className="text-rose-500">*</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {ASSIGNMENT_EXAM_TYPES.map((option) => {
                    const isSelected = examType === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setExamType(option)}
                        className={`px-3.5 py-3 rounded-2xl border text-xs font-extrabold text-left flex items-center justify-between gap-2 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-md shadow-indigo-600/20'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40'
                        }`}
                      >
                        <span>{option}</span>
                        <span
                          className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                            isSelected ? 'border-white bg-white/20' : 'border-slate-300'
                          }`}
                        >
                          {isSelected && <span className="w-2 h-2 rounded-full bg-white" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. LINK GOOGLE FORM */}
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                  <LinkIcon className="w-3.5 h-3.5 text-indigo-600" />
                  <span>4. Link Google Form</span>
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="url"
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder="https://docs.google.com/forms/d/e/... atau https://forms.gle/..."
                  className={`w-full px-4 py-2.5 bg-slate-50 border rounded-2xl text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:bg-white transition-all ${
                    liveUrlValidation && !liveUrlValidation.valid
                      ? 'border-rose-400 focus:ring-rose-500'
                      : liveUrlValidation?.valid
                      ? 'border-emerald-400 focus:ring-emerald-500'
                      : 'border-slate-200 focus:ring-indigo-500'
                  }`}
                  required
                />
                {liveUrlValidation && !liveUrlValidation.valid && (
                  <p className="text-[11px] text-rose-600 font-bold flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{liveUrlValidation.error}</span>
                  </p>
                )}
                {liveUrlValidation && liveUrlValidation.valid && (
                  <p className="text-[11px] text-emerald-700 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {liveUrlValidation.isGoogleForm
                        ? 'Link Google Form aman (https://) terverifikasi.'
                        : 'Link aman (https://) valid dan siap disimpan.'}
                    </span>
                  </p>
                )}
              </div>

              {/* Modal Footer Actions */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={isSaving}
                  className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    isSaving ||
                    selectedClassIds.length === 0 ||
                    !subject.trim() ||
                    !liveUrlValidation?.valid
                  }
                  className="px-5 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black shadow-md shadow-indigo-600/20 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {isSaving ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Simpan</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
