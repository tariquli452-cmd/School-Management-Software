import { useCallback, useEffect, useRef, useState } from 'react';
import { Bus, Download, Plus, Printer, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import type { Language, SchoolSettings, Student, TransportAllocation, TransportRoute, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface TransportModuleProps {
  settings: SchoolSettings;
  students: Student[];
  role: UserRole;
  lang: Language;
}

export default function TransportModule({ settings, students, role, lang }: TransportModuleProps) {
  const isAdmin = role === 'admin';
  const isStudent = role === 'student';
  const printRef = useRef<HTMLDivElement>(null);

  const [routes, setRoutes] = useState<TransportRoute[]>([]);
  const [allocations, setAllocations] = useState<TransportAllocation[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Route form
  const [routeName, setRouteName] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [departureTime, setDepartureTime] = useState('08:00 AM');
  const [monthlyFare, setMonthlyFare] = useState('0');
  const [stops, setStops] = useState('');

  // Allocation form
  const [allocRouteId, setAllocRouteId] = useState('');
  const [allocStudentId, setAllocStudentId] = useState('');
  const [pickupStop, setPickupStop] = useState('');
  const [allocFare, setAllocFare] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [rRows, aRows] = await Promise.all([
        apiFetch<TransportRoute[]>('/api/transport/routes'),
        apiFetch<TransportAllocation[]>('/api/transport/allocations'),
      ]);
      setRoutes(rRows);
      setAllocations(aRows);
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load transport data' });
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !routeName.trim()) return;
    setMessage(null);
    try {
      await apiFetch('/api/transport/routes', {
        method: 'POST',
        body: JSON.stringify({
          route_name: routeName.trim(),
          vehicle_no: vehicleNo.trim(),
          driver_name: driverName.trim(),
          driver_phone: driverPhone.trim(),
          departure_time: departureTime.trim(),
          monthly_fare: Number(monthlyFare) || 0,
          stops: stops.trim(),
        }),
      });
      setRouteName('');
      setVehicleNo('');
      setDriverName('');
      setDriverPhone('');
      setStops('');
      setMessage({ type: 'success', text: t(lang, 'বাস রুট সেভ হয়েছে।', 'Transport route saved.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save route' });
    }
  };

  const handleAssignStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !allocRouteId || !allocStudentId) return;
    setMessage(null);
    try {
      await apiFetch('/api/transport/allocations', {
        method: 'POST',
        body: JSON.stringify({
          route_id: Number(allocRouteId),
          student_id: Number(allocStudentId),
          pickup_stop: pickupStop.trim(),
          monthly_fare: Number(allocFare) || 0,
        }),
      });
      setAllocStudentId('');
      setPickupStop('');
      setAllocFare('');
      setMessage({ type: 'success', text: t(lang, 'ছাত্রকে রুটে যুক্ত করা হয়েছে।', 'Student assigned to bus route.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to assign student' });
    }
  };

  const handleExport = () => {
    exportRowsToExcel(
      allocations.map((a) => ({
        Route: a.route_name || '',
        Vehicle: a.vehicle_no || '',
        Student: a.student_name || '',
        Class: a.class_name || '',
        Roll: a.roll_no || '',
        'Pickup Stop': a.pickup_stop,
        'Monthly Fare': a.monthly_fare,
        Phone: a.phone || '',
      })),
      'Transport_Allocations.xlsx',
      'Transport'
    );
  };

  return (
    <div className="space-y-5">
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <Bus className="w-4 h-4 text-sky-800" />
            {t(lang, 'ট্রান্সপোর্ট ও বাস রুট ম্যানেজমেন্ট', 'Transport & Bus Routes')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(lang, 'বাস রুট, ড্রাইভারের তথ্য ও ছাত্রদের পিকআপ স্টপ পরিচালনা করুন।', 'Manage school buses, drivers, pickup stops, and student route assignments.')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleExport} className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 flex items-center gap-1.5 cursor-pointer">
            <Download className="w-3.5 h-3.5" /> Excel
          </button>
          <button type="button" onClick={() => handleSmartPrint(printRef.current, 'Transport_Routes.pdf', 'portrait')} className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] flex items-center gap-1.5 cursor-pointer">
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
          <form onSubmit={handleSaveRoute} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <Plus className="w-4 h-4 text-sky-800" />
              {t(lang, 'নতুন বাস রুট যোগ করুন', 'Add / Update Route')}
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input type="text" value={routeName} onChange={(e) => setRouteName(e.target.value)} placeholder={t(lang, 'রুটের নাম *', 'Route Name *')} required className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} placeholder={t(lang, 'গাড়ি নং', 'Bus / Vehicle No')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={driverName} onChange={(e) => setDriverName(e.target.value)} placeholder={t(lang, 'ড্রাইভারের নাম', 'Driver Name')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} placeholder={t(lang, 'ড্রাইভারের ফোন', 'Driver Phone')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={departureTime} onChange={(e) => setDepartureTime(e.target.value)} placeholder="08:00 AM" className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="number" min={0} value={monthlyFare} onChange={(e) => setMonthlyFare(e.target.value)} placeholder={t(lang, 'মাসিক ভাড়া (₹)', 'Monthly Fare (₹)')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <input type="text" value={stops} onChange={(e) => setStops(e.target.value)} placeholder={t(lang, 'স্টপসমূহ (কমা দিয়ে লিখুন)', 'Stops (comma separated)')} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <button type="submit" className="w-full py-2.5 bg-sky-800 hover:bg-sky-900 text-white text-xs font-semibold rounded-lg cursor-pointer">
              {t(lang, 'রুট সেভ করুন', 'Save Route')}
            </button>
          </form>

          <form onSubmit={handleAssignStudent} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 border-b border-slate-100 pb-2">
              {t(lang, 'ছাত্রকে বাস রুটে বরাদ্দ করুন', 'Assign Student to Route')}
            </h3>
            <select value={allocRouteId} onChange={(e) => setAllocRouteId(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
              <option value="">{t(lang, 'রুট নির্বাচন করুন...', 'Select route...')}</option>
              {routes.map((r) => <option key={r.id} value={r.id}>{r.route_name} ({r.vehicle_no || 'Bus'}) • ₹{r.monthly_fare}</option>)}
            </select>
            <select value={allocStudentId} onChange={(e) => setAllocStudentId(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
              <option value="">{t(lang, 'ছাত্র নির্বাচন করুন...', 'Select student...')}</option>
              {students.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.class_name} · Roll {s.roll_no})</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2.5">
              <input type="text" value={pickupStop} onChange={(e) => setPickupStop(e.target.value)} placeholder={t(lang, 'পিকআপ স্টপ', 'Pickup Stop')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="number" min={0} value={allocFare} onChange={(e) => setAllocFare(e.target.value)} placeholder={t(lang, 'ভাড়া (খালি রাখলে রুট ভাড়া)', 'Fare (blank = default)')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <button type="submit" className="w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg cursor-pointer">
              {t(lang, 'বরাদ্দ করুন', 'Assign Student')}
            </button>
          </form>
        </div>
      )}

      <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="hidden print:block mb-3">
          <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'ট্রান্সপোর্ট রুট ও ছাত্র তালিকা', 'Transport Routes & Passenger List')} compact />
        </div>

        {!isStudent && (
          <div>
            <h3 className="text-sm font-bold text-slate-950 mb-2">{t(lang, 'সক্রিয় বাস রুটসমূহ', 'Active Routes')} ({routes.length})</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {routes.map((r) => (
                <div key={r.id} className="border border-slate-200 rounded-lg p-3.5 bg-slate-50/70 space-y-1 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-bold text-slate-900">{r.route_name}</div>
                    {isAdmin && (
                      <button type="button" onClick={() => void apiFetch(`/api/transport/routes/${r.id}`, { method: 'DELETE' }).then(loadData)} className="no-print text-red-600 hover:bg-red-50 p-1 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                    )}
                  </div>
                  <div className="text-slate-600">{r.vehicle_no || '—'} · {r.departure_time || '—'}</div>
                  <div className="text-slate-700">{t(lang, 'ড্রাইভার:', 'Driver:')} {r.driver_name || '—'} {r.driver_phone ? `(${r.driver_phone})` : ''}</div>
                  <div className="text-slate-500 text-[11px]">{r.stops || '—'}</div>
                  <div className="pt-1 flex justify-between font-semibold text-sky-900">
                    <span>₹{r.monthly_fare}/mo</span>
                    <span>{r.student_count || 0} students</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className="text-sm font-bold text-slate-950 mb-2">
            {isStudent ? t(lang, 'আমার বাস রুট', 'My Assigned Bus Route') : t(lang, 'ছাত্রদের বাস বরাদ্দ তালিকা', 'Assigned Students')} ({allocations.length})
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse border border-slate-200">
              <thead>
                <tr className="bg-slate-50 text-left text-slate-600 border-b border-slate-200">
                  <th className="py-2 px-3">{t(lang, 'রুট', 'Route')}</th>
                  <th className="py-2 px-3">{t(lang, 'ছাত্র', 'Student')}</th>
                  <th className="py-2 px-3">{t(lang, 'পিকআপ স্টপ', 'Pickup Stop')}</th>
                  <th className="py-2 px-3 text-right">{t(lang, 'মাসিক ভাড়া', 'Fare')}</th>
                  {isAdmin && <th className="no-print py-2 px-3 text-right">{t(lang, 'মুছুন', 'Remove')}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allocations.length === 0 ? (
                  <tr><td colSpan={5} className="py-6 text-center text-slate-500">{t(lang, 'কোনো বরাদ্দ পাওয়া যায়নি।', 'No transport allocations found.')}</td></tr>
                ) : (
                  allocations.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 px-3 font-semibold text-slate-900">{a.route_name} <span className="text-slate-500 font-normal">({a.vehicle_no || '—'})</span></td>
                      <td className="py-2 px-3">{a.student_name} <span className="text-[11px] text-slate-500">({a.class_name} · Roll {a.roll_no})</span></td>
                      <td className="py-2 px-3 text-slate-700">{a.pickup_stop || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono">₹{a.monthly_fare}</td>
                      {isAdmin && (
                        <td className="no-print py-2 px-3 text-right">
                          <button type="button" onClick={() => void apiFetch(`/api/transport/allocations/${a.id}`, { method: 'DELETE' }).then(loadData)} className="p-1 text-red-600 hover:bg-red-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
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
