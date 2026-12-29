import { useCallback, useEffect, useRef, useState } from 'react';
import { Building2, Download, Plus, Printer, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import type { HostelAllocation, HostelRoom, Language, SchoolSettings, Student, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface HostelModuleProps {
  settings: SchoolSettings;
  students: Student[];
  role: UserRole;
  lang: Language;
}

export default function HostelModule({ settings, students, role, lang }: HostelModuleProps) {
  const isAdmin = role === 'admin';
  const isStudent = role === 'student';
  const printRef = useRef<HTMLDivElement>(null);

  const [rooms, setRooms] = useState<HostelRoom[]>([]);
  const [allocations, setAllocations] = useState<HostelAllocation[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Room form
  const [hostelName, setHostelName] = useState('Main Hostel');
  const [roomNo, setRoomNo] = useState('');
  const [roomType, setRoomType] = useState('Boys');
  const [capacity, setCapacity] = useState('4');
  const [monthlyFee, setMonthlyFee] = useState('0');
  const [wardenName, setWardenName] = useState('');

  // Allocation form
  const [allocRoomId, setAllocRoomId] = useState('');
  const [allocStudentId, setAllocStudentId] = useState('');
  const [bedNo, setBedNo] = useState('');
  const [allocFee, setAllocFee] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [rRows, aRows] = await Promise.all([
        apiFetch<HostelRoom[]>('/api/hostel/rooms'),
        apiFetch<HostelAllocation[]>('/api/hostel/allocations'),
      ]);
      setRooms(rRows);
      setAllocations(aRows);
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load hostel data' });
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !hostelName.trim() || !roomNo.trim()) return;
    setMessage(null);
    try {
      await apiFetch('/api/hostel/rooms', {
        method: 'POST',
        body: JSON.stringify({
          hostel_name: hostelName.trim(),
          room_no: roomNo.trim(),
          room_type: roomType,
          capacity: Number(capacity) || 4,
          monthly_fee: Number(monthlyFee) || 0,
          warden_name: wardenName.trim(),
        }),
      });
      setRoomNo('');
      setWardenName('');
      setMessage({ type: 'success', text: t(lang, 'হোস্টেল রুম সেভ হয়েছে।', 'Hostel room saved.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save room' });
    }
  };

  const handleAssignStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !allocRoomId || !allocStudentId) return;
    setMessage(null);
    try {
      await apiFetch('/api/hostel/allocations', {
        method: 'POST',
        body: JSON.stringify({
          room_id: Number(allocRoomId),
          student_id: Number(allocStudentId),
          bed_no: bedNo.trim(),
          monthly_fee: Number(allocFee) || 0,
        }),
      });
      setAllocStudentId('');
      setBedNo('');
      setAllocFee('');
      setMessage({ type: 'success', text: t(lang, 'ছাত্রকে রুমে বরাদ্দ করা হয়েছে।', 'Student assigned to hostel room.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to assign student' });
    }
  };

  const handleExport = () => {
    exportRowsToExcel(
      allocations.map((a) => ({
        Hostel: a.hostel_name || '',
        Room: a.room_no || '',
        Type: a.room_type || '',
        Bed: a.bed_no || '',
        Student: a.student_name || '',
        Class: a.class_name || '',
        Roll: a.roll_no || '',
        'Monthly Fee': a.monthly_fee,
        Phone: a.phone || '',
      })),
      'Hostel_Allocations.xlsx',
      'Hostel'
    );
  };

  return (
    <div className="space-y-5">
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-purple-800" />
            {t(lang, 'হোস্টেল ম্যানেজমেন্ট', 'Hostel Management')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(lang, 'হোস্টেল রুম, বেড সংখ্যা, ওয়ার্ডেন ও ছাত্র বরাদ্দ পরিচালনা করুন।', 'Manage hostel rooms, bed capacity, wardens, and resident allocations.')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleExport} className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 flex items-center gap-1.5 cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button type="button" onClick={() => handleSmartPrint(printRef.current, 'Hostel_List.pdf', 'portrait')} className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] flex items-center gap-1.5 cursor-pointer">
            <Printer className="w-3.5 h-3.5" /> {t(lang, 'প্রিন্ট', 'Print')}
          </button>
        </div>
      </div>

      {message && (
        <div className={`no-print px-4 py-3 rounded-lg border text-xs font-medium ${message.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {message.text}
        </div>
      )}

      {isAdmin && (
        <div className="no-print grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleSaveRoom} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <Plus className="w-4 h-4 text-purple-800" />
              {t(lang, 'নতুন রুম যোগ করুন', 'Add / Update Hostel Room')}
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input type="text" value={hostelName} onChange={(e) => setHostelName(e.target.value)} placeholder={t(lang, 'হোস্টেলের নাম *', 'Hostel Name *')} required className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={roomNo} onChange={(e) => setRoomNo(e.target.value)} placeholder={t(lang, 'রুম নম্বর *', 'Room No *')} required className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <select value={roomType} onChange={(e) => setRoomType(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="Boys">Boys</option>
                <option value="Girls">Girls</option>
                <option value="Staff">Staff</option>
              </select>
              <input type="number" min={1} max={50} value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Beds" required className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="number" min={0} value={monthlyFee} onChange={(e) => setMonthlyFee(e.target.value)} placeholder={t(lang, 'মাসিক ফি (₹)', 'Monthly Fee (₹)')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={wardenName} onChange={(e) => setWardenName(e.target.value)} placeholder={t(lang, 'ওয়ার্ডেনের নাম', 'Warden Name')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-purple-800 hover:bg-purple-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
              {t(lang, 'রুম সেভ করুন', 'Save Room')}
            </button>
          </form>

          <form onSubmit={handleAssignStudent} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 border-b border-slate-100 pb-2">
              {t(lang, 'ছাত্রকে রুমে বরাদ্দ করুন', 'Allocate Student to Room')}
            </h3>
            <select value={allocRoomId} onChange={(e) => setAllocRoomId(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
              <option value="">{t(lang, 'রুম নির্বাচন করুন...', 'Select room...')}</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.hostel_name} - Room {r.room_no} ({r.occupied_count || 0}/{r.capacity} beds) • ₹{r.monthly_fee}
                </option>
              ))}
            </select>
            <select value={allocStudentId} onChange={(e) => setAllocStudentId(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
              <option value="">{t(lang, 'ছাত্র নির্বাচন করুন...', 'Select student...')}</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.class_name} · Roll {s.roll_no})</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2.5">
              <input type="text" value={bedNo} onChange={(e) => setBedNo(e.target.value)} placeholder={t(lang, 'বেড নং (যেমন B1)', 'Bed No (e.g. B1)')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="number" min={0} value={allocFee} onChange={(e) => setAllocFee(e.target.value)} placeholder={t(lang, 'ফি (খালি = রুম ফি)', 'Fee (blank = default)')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
              {t(lang, 'বরাদ্দ করুন', 'Assign Room')}
            </button>
          </form>
        </div>
      )}

      <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="hidden print:block mb-3">
          <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'হোস্টেল রুম ও ছাত্র তালিকা', 'Hostel Rooms & Residents')} compact />
        </div>

        {!isStudent && (
          <div>
            <h3 className="text-sm font-bold text-slate-950 mb-2">{t(lang, 'হোস্টেল রুমসমূহ', 'Rooms Overview')} ({rooms.length})</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {rooms.map((r) => {
                const occ = r.occupied_count || 0;
                const pct = Math.min(100, Math.round((occ / Math.max(1, r.capacity)) * 100));
                return (
                  <div key={r.id} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{r.hostel_name} · Room {r.room_no}</div>
                        <div className="text-[11px] text-slate-500">{r.room_type}{r.warden_name ? ` · Warden: ${r.warden_name}` : ''}</div>
                      </div>
                      {isAdmin && (
                        <button type="button" onClick={() => void apiFetch(`/api/hostel/rooms/${r.id}`, { method: 'DELETE' }).then(loadData)} className="no-print text-red-600 hover:bg-red-50 p-1 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                      )}
                    </div>
                    <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                      <div className={`h-full rounded-full ${occ >= r.capacity ? 'bg-red-600' : 'bg-purple-700'}`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex justify-between text-[11px] font-semibold">
                      <span className="text-purple-900">{occ}/{r.capacity} {t(lang, 'বেড ব্যবহৃত', 'beds occupied')}</span>
                      <span className="text-slate-700">₹{r.monthly_fee}/mo</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div>
          <h3 className="text-sm font-bold text-slate-950 mb-2">
            {isStudent ? t(lang, 'আমার হোস্টেল রুম', 'My Assigned Hostel Room') : t(lang, 'আবাসিক ছাত্র তালিকা', 'Hostel Residents')} ({allocations.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-slate-200">
              <thead>
                <tr className="bg-slate-50 text-left text-slate-600 border-b border-slate-200">
                  <th className="py-2 px-3">{t(lang, 'হোস্টেল ও রুম', 'Hostel / Room')}</th>
                  <th className="py-2 px-3">{t(lang, 'ছাত্র', 'Student')}</th>
                  <th className="py-2 px-3">{t(lang, 'বেড নং', 'Bed')}</th>
                  <th className="py-2 px-3 text-right">{t(lang, 'মাসিক ফি', 'Fee')}</th>
                  {isAdmin && <th className="no-print py-2 px-3 text-right">{t(lang, 'মুছুন', 'Remove')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allocations.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-500">{t(lang, 'কোনো আবাসিক ছাত্র নেই।', 'No hostel residents assigned.')}</td></tr>
                ) : (
                  allocations.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 px-3 font-semibold text-slate-900">{a.hostel_name} · Room {a.room_no}</td>
                      <td className="py-2 px-3">{a.student_name} <span className="text-[11px] text-slate-500">({a.class_name} · Roll {a.roll_no})</span></td>
                      <td className="py-2 px-3 font-mono">{a.bed_no || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{a.monthly_fee}</td>
                      {isAdmin && (
                        <td className="no-print py-2 px-3 text-right">
                          <button type="button" onClick={() => void apiFetch(`/api/hostel/allocations/${a.id}`, { method: 'DELETE' }).then(loadData)} className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
