'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useAppState } from '../StateProvider';
import { useConfirm } from '../ui/ConfirmDialog';
import {
  Card, CardHeader, CardTitle, CardContent,
  Button, Input, Select, Badge, Dialog, Textarea,
  Table, TableHeader, TableBody, TableRow, TableHead, TableCell
} from '../ui/core';
import {
  Clock, MapPin, Camera, CheckCircle2, AlertTriangle, 
  XCircle, RotateCcw, Calendar, History, ShieldAlert,
  ArrowRight, ShieldCheck, User, Building2, Eye, ExternalLink,
  ChevronRight, RefreshCw, Send, Check, Award, Bell, FileText, Plus, Upload, Smartphone, Monitor,
  Download, IndianRupee, LayoutDashboard, Cake, ClipboardCheck, Receipt, Laptop, LifeBuoy, Network, Target
} from 'lucide-react';
import { HrmsDocumentsSection } from './hrms/HrmsDocumentsOnboarding';
import { EmployeeTaxDeclarationSection, EmployeePmsSection } from './hrms/EmployeeExtrasSection';
import { HrmsExpensesLoansSection } from './hrms/HrmsExpensesLoansSection';
import {
  HrmsAssetsSection,
  HrmsHelpdeskSection,
  HrmsLettersSection,
  HrmsOrgChartSection
} from './hrms/HrmsOperationsExtrasSection';
import { generatePayslipPdf } from '../../app/lib/payslipPdfGenerator';

function getModuleISTDateString(d = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch {
    const offset = 5.5 * 60 * 60 * 1000;
    return new Date(d.getTime() + offset).toISOString().split('T')[0];
  }
}

export default function MyAttendanceView({ initialTab = 'my_dashboard', controlledTab, onTabChange, hideTabsBar = false } = {}) {
  const { user, projects: rawProjects, companySettings, callRpc } = useAppState();
  const confirmDialog = useConfirm();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successToast, setSuccessToast] = useState(null);
  const [errorToast, setErrorToast] = useState(null);
  const triggerToast = useCallback((msg, type = 'success') => {
    if (type === 'error') {
      setErrorToast(msg);
      setTimeout(() => setErrorToast(null), 5000);
    } else {
      setSuccessToast(msg);
      setTimeout(() => setSuccessToast(null), 4000);
    }
  }, []);

  // Profile and today's state
  const [employeeProfile, setEmployeeProfile] = useState(null);
  const [todayRecord, setTodayRecord] = useState(null);
  const [isOvernightShift, setIsOvernightShift] = useState(false);
  const [recentMissedPunch, setRecentMissedPunch] = useState(null);
  const [activeProject, setActiveProject] = useState('');
  const [historyRecords, setHistoryRecords] = useState([]);
  const [regularisations, setRegularisations] = useState([]);
  const [internalActiveTab, setInternalActiveTab] = useState(initialTab);
  const activeTab = controlledTab ?? internalActiveTab;
  const setActiveTab = useCallback((tabId) => {
    setInternalActiveTab(tabId);
    if (onTabChange) onTabChange(tabId);
  }, [onTabChange]);
  const [selfDashboard, setSelfDashboard] = useState(null);

  // Leaves & Policies state
  const [leaveBalances, setLeaveBalances] = useState([]);
  const [myLeaveRequests, setMyLeaveRequests] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [companyHolidays, setCompanyHolidays] = useState([]);
  const [shifts, setShifts] = useState([]);
  const [holidayYearFilter, setHolidayYearFilter] = useState(new Date().getFullYear());
  const [announcements, setAnnouncements] = useState([]);
  const [compOffSummary, setCompOffSummary] = useState(null);
  const [compOffModalOpen, setCompOffModalOpen] = useState(false);
  const [submittingCompOff, setSubmittingCompOff] = useState(false);
  const [compOffForm, setCompOffForm] = useState({
    worked_date: getModuleISTDateString(),
    work_type: 'holiday',
    hours_worked: 8.5,
    credit_days: 1,
    reason: ''
  });
  const [myPayslips, setMyPayslips] = useState([]);
  const [teamApprovals, setTeamApprovals] = useState({ leaves: [], compOffs: [], regularisations: [], totalPending: 0 });
  const [applyLeaveModalOpen, setApplyLeaveModalOpen] = useState(false);
  const [applyLeaveForm, setApplyLeaveForm] = useState({
    leave_type_code: 'CL',
    start_date: getModuleISTDateString(),
    end_date: getModuleISTDateString(),
    is_half_day: false,
    half_day_type: 'first_half',
    reason: ''
  });
  const [applyingLeave, setApplyingLeave] = useState(false);
  const [teamReviewBusyKey, setTeamReviewBusyKey] = useState('');

  // Live digital clock
  const [currentTime, setCurrentTime] = useState('');

  // Punch modal state
  const [punchModalOpen, setPunchModalOpen] = useState(false);
  const [punchType, setPunchType] = useState('in'); // 'in' | 'out'
  const [punchSubmitting, setPunchSubmitting] = useState(false);

  // Camera & Media stream
  const videoRef = useRef(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [selfiePreview, setSelfiePreview] = useState(null);
  const streamRef = useRef(null);

  // Camera fallback & File upload
  const fileInputRef = useRef(null);
  const [outOfSiteWarning, setOutOfSiteWarning] = useState(null);

  // Reliable IST Time Formatter (prevents UTC/local machine discrepancies)
  const formatTimeIST = (time) => {
    if (!time) return '—';
    try {
      const d = new Date(time);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleTimeString('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
    } catch {
      return '—';
    }
  };

  // Reliable IST Date Formatter YYYY-MM-DD
  const getISTDateString = (d = new Date()) => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(d);
    } catch {
      const offset = 5.5 * 60 * 60 * 1000;
      const ist = new Date(d.getTime() + offset);
      return ist.toISOString().split('T')[0];
    }
  };

  // GPS Coordinates
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsCoords, setGpsCoords] = useState(null);
  const [gpsAddress, setGpsAddress] = useState('');
  const [gpsError, setGpsError] = useState(null);
  const gpsWatchIdRef = useRef(null);
  const cameraRequest = useRef(0);
  const gpsRequest = useRef(0);
  const bestFix = useRef(null);
  const geoDebounceRef = useRef(null);

  // Regularisation modal state
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [regFormData, setRegFormData] = useState({
    date: getModuleISTDateString(),
    project: '',
    proposed_punch_in: '09:00',
    proposed_punch_out: '18:00',
    reason: ''
  });
  const [submittingReg, setSubmittingReg] = useState(false);

  // View Past Punches Modals
  const [viewSelfieModal, setViewSelfieModal] = useState(null);
  const [viewMapModal, setViewMapModal] = useState(null);
  const [historyStartDate, setHistoryStartDate] = useState(() => {
    const d = new Date(Date.now() - 29 * 86400000);
    return getISTDateString(d);
  });
  const [historyEndDate, setHistoryEndDate] = useState(() => getISTDateString(new Date()));

  // Available project list
  const projectList = useMemo(() => {
    const set = new Set();
    if (Array.isArray(rawProjects)) {
      rawProjects.forEach(p => {
        const name = typeof p === 'string' ? p : p?.project || p?.name;
        if (name) set.add(name);
      });
    }
    return Array.from(set).sort();
  }, [rawProjects]);
  const projectListRef = useRef(projectList);
  useEffect(() => { projectListRef.current = projectList; }, [projectList]);

  // Live Clock updater
  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }));
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  // Fetch Attendance & Self-Dashboard Data (Wave 1 unblocks KPIs immediately; Wave 2 hydrates secondary tabs in background)
  const loadAttendanceData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const pSelf = callRpc('getEmployeeSelfDashboard', {}).catch(() => null);
      const pToday = callRpc('getMyAttendanceToday');
      const pApprovals = callRpc('getPendingApprovalsSummary').catch(() => null);

      // Start secondary calls immediately in parallel without blocking Wave 1 numbers
      const pHistory = callRpc('getMyAttendanceHistory', { startDate: historyStartDate, endDate: historyEndDate }).catch(() => []);
      const pRegs = callRpc('listAttendanceRegularisations', {}).catch(() => []);
      const pTypes = callRpc('getLeaveTypes').catch(() => []);
      const pHolidays = callRpc('getHrmsHolidays', { year: holidayYearFilter }).catch(() => []);
      const pAnns = callRpc('getHrmsAnnouncements').catch(() => []);
      const pShifts = callRpc('getHrmsShifts').catch(() => []);
      const pSlips = callRpc('listPayslips', { selfOnly: true }).catch(() => []);

      // Unblock core dashboard & punch state as soon as critical Wave 1 completes
      const [dashData, todayData, approvalsData] = await Promise.all([pSelf, pToday, pApprovals]);

      if (dashData) {
        setSelfDashboard(dashData);
        if (Array.isArray(dashData.leaveBalances) && dashData.leaveBalances.length > 0) {
          setLeaveBalances(dashData.leaveBalances);
        }
        if (Array.isArray(dashData.upcomingHolidays)) {
          setCompanyHolidays(prev => (prev.length === 0 ? dashData.upcomingHolidays : prev));
        }
      }
      if (approvalsData) {
        setTeamApprovals({
          leaves: approvalsData.leaves || [],
          compOffs: approvalsData.compOffs || [],
          regularisations: approvalsData.regularisations || [],
          totalPending: approvalsData.totalPending || 0
        });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('hrms:pending-count', { detail: approvalsData.totalPending || 0 }));
        }
      }

      const empId = todayData?.employee?.employee_id;
      if (todayData) {
        setEmployeeProfile(todayData.employee);
        setTodayRecord(todayData.record);
        setIsOvernightShift(Boolean(todayData.isOvernightShift));
        setRecentMissedPunch(todayData.recentMissedPunch || null);
        const resolvedProj = todayData.activeProject || (projectListRef.current[0] || 'General Project');
        setActiveProject(resolvedProj);
        setRegFormData(prev => ({ ...prev, project: resolvedProj }));
      }

      // Render dashboard numbers right away; finish hydrating remaining tables concurrently
      setLoading(false);

      const empSpecificPromises = empId
        ? Promise.all([
            callRpc('getEmployeeLeaveBalances', { employee_id: empId }).catch(() => null),
            callRpc('listLeaveRequests', { employee_id: empId }).catch(() => []),
            callRpc('getCompOffSummary', { employee_id: empId }).catch(() => null)
          ])
        : Promise.resolve([null, [], null]);

      const [
        [bals, reqs, compSum],
        historyData,
        regData,
        typesData,
        holidaysData,
        annData,
        shiftsData,
        slips
      ] = await Promise.all([
        empSpecificPromises,
        pHistory,
        pRegs,
        pTypes,
        pHolidays,
        pAnns,
        pShifts,
        pSlips
      ]);

      if (Array.isArray(bals)) setLeaveBalances(bals);
      if (Array.isArray(reqs)) setMyLeaveRequests(reqs);
      if (compSum) setCompOffSummary(compSum);
      if (Array.isArray(slips)) setMyPayslips(slips);
      if (Array.isArray(typesData)) setLeaveTypes(typesData);
      if (Array.isArray(holidaysData)) setCompanyHolidays(holidaysData);
      if (Array.isArray(annData)) setAnnouncements(annData);
      if (Array.isArray(shiftsData)) setShifts(shiftsData);
      if (Array.isArray(historyData)) setHistoryRecords(historyData);
      if (Array.isArray(regData)) {
        setRegularisations(empId ? regData.filter(r => r.employee_id === empId) : regData);
      }
    } catch (err) {
      console.error('Failed to load my attendance data:', err);
      setError(err.message || 'Failed to load attendance information');
    } finally {
      setLoading(false);
    }
  }, [callRpc, holidayYearFilter]);

  const lastSyncRef = useRef(0);
  useEffect(() => {
    lastSyncRef.current = Date.now();
    loadAttendanceData();
  }, [loadAttendanceData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onRefresh = () => {
      lastSyncRef.current = Date.now();
      loadAttendanceData();
    };
    const onForeground = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (punchModalOpen) return;
      if (Date.now() - lastSyncRef.current < 15000) return;
      lastSyncRef.current = Date.now();
      loadAttendanceData();
    };
    window.addEventListener('hrms:refresh', onRefresh);
    window.addEventListener('focus', onForeground);
    document.addEventListener('visibilitychange', onForeground);
    return () => {
      window.removeEventListener('hrms:refresh', onRefresh);
      window.removeEventListener('focus', onForeground);
      document.removeEventListener('visibilitychange', onForeground);
    };
  }, [loadAttendanceData, punchModalOpen]);

  // -------------------------------------------------------------
  // Camera & GPS Handling
  // -------------------------------------------------------------
  const stopCamera = useCallback(() => {
    cameraRequest.current++;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => {
        track.stop();
      });
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    const request = cameraRequest.current;
    setCameraError(null);
    setSelfiePreview(null);
    try {
      const constraints = {
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 }
        },
        audio: false
      };
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch (error) {
        if (request !== cameraRequest.current || error.name !== 'OverconstrainedError') throw error;
        // Retry when the camera cannot satisfy the requested constraints.
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }

      if (request !== cameraRequest.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(e => console.warn('Video play error:', e));
      }
    } catch (err) {
      if (request !== cameraRequest.current) return;
      console.error('Camera access error:', err);
      setCameraError('Camera access denied. Please grant permission in your browser to verify selfie attendance.');
      setCameraActive(false);
    }
  }, [stopCamera]);

  // Native file upload / mobile camera capture fallback
  const handleFileCapture = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    stopCamera();
    const request = cameraRequest.current;
    const reader = new FileReader();
    reader.onload = (readerEvent) => {
      const img = new Image();
      img.onload = () => {
        if (request !== cameraRequest.current) return;
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        const maxDim = 800;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.85);
        setSelfiePreview(compressedDataUrl);
        setCameraError(null);
        stopCamera();
      };
      img.src = readerEvent.target.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const captureSelfie = useCallback(() => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      if (!video.videoWidth || video.readyState < 2) { setCameraError('Camera is starting. Please try the selfie again.'); return; }
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      // Mirror image horizontally for standard selfie feel
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      setSelfiePreview(dataUrl);
      stopCamera();
    } catch (err) {
      console.error('Failed to capture selfie:', err);
      setCameraError('Failed to capture image snapshot. Please retry.');
    }
  }, [stopCamera]);

  const stopGpsWatching = useCallback(() => {
    gpsRequest.current++;
    clearTimeout(geoDebounceRef.current);
    if (gpsWatchIdRef.current != null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }
    setGpsLoading(false);
  }, []);

  const fetchGpsLocation = useCallback(() => {
    stopGpsWatching();
    const request = gpsRequest.current;
    bestFix.current = null;
    setGpsCoords(null);
    setGpsAddress('');
    setGpsLoading(true);
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation is not supported by your device or browser.');
      setGpsLoading(false);
      return;
    }

    const onPositionSuccess = (pos) => {
      const { latitude, longitude, accuracy } = pos.coords;
      const roundedAcc = Math.round(accuracy);
      if (request !== gpsRequest.current || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return;
      if (bestFix.current && roundedAcc > bestFix.current.accuracy + 30) return;
      const fix = { latitude, longitude, accuracy: roundedAcc };
      bestFix.current = fix;
      setGpsCoords(fix);
      setGpsError(null);
      setGpsAddress('');
      setGpsLoading(false);
      // Debounce reverse geocoding so rapid GPS fixes don't get 429 rate-limited
      if (geoDebounceRef.current) clearTimeout(geoDebounceRef.current);
      geoDebounceRef.current = setTimeout(async () => {
        try {
          const geoRes = await callRpc('reverseGeocodeLocation', { latitude, longitude });
          if (request === gpsRequest.current && bestFix.current === fix) setGpsAddress(geoRes?.address || '');
        } catch {
          // The server can resolve an address when the punch is submitted.
        }
      }, 600);
    };

    const onPositionError = (err) => {
      if (request !== gpsRequest.current || bestFix.current) return;
      setGpsLoading(false);
      let errMsg = 'Unable to retrieve GPS coordinates. Please enable location permissions.';
      if (err.code === 1) errMsg = 'Location permission denied. Please allow location access in your browser settings.';
      else if (err.code === 2) errMsg = 'Location unavailable. Ensure GPS is turned ON on your device.';
      else if (err.code === 3) errMsg = 'GPS satellite lock timed out. Tap "Retry GPS" to re-acquire.';
      setGpsError(errMsg);
    };

    // Fast initial fix
    navigator.geolocation.getCurrentPosition(
      onPositionSuccess,
      onPositionError,
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    // Continuous high-precision satellite tracking
    try {
      gpsWatchIdRef.current = navigator.geolocation.watchPosition(
        onPositionSuccess,
        (err) => console.warn('GPS continuous watch warning:', err.message),
        { enableHighAccuracy: true, timeout: 25000, maximumAge: 0 }
      );
    } catch (e) {
      console.warn('watchPosition error:', e);
    }
  }, [callRpc, stopGpsWatching]);

  // Component unmount hardware cleanup
  useEffect(() => {
    return () => {
      stopCamera();
      stopGpsWatching();
    };
  }, [stopCamera, stopGpsWatching]);

  // Clean re-attachment when switching back from selfie preview to active camera
  useEffect(() => {
    if (cameraActive && !selfiePreview && videoRef.current && streamRef.current) {
      if (videoRef.current.srcObject !== streamRef.current) {
        videoRef.current.srcObject = streamRef.current;
        videoRef.current.play().catch(e => console.warn('Video attach play error:', e));
      }
    }
  }, [cameraActive, selfiePreview]);

  // When punch modal opens: start camera & fetch GPS
  const handleOpenPunchModal = (type) => {
    setPunchType(type);
    setPunchModalOpen(true);
    setSelfiePreview(null);
    setOutOfSiteWarning(null);
    fetchGpsLocation();
    startCamera();
  };

  const handleClosePunchModal = () => {
    stopCamera();
    stopGpsWatching();
    setPunchModalOpen(false);
    setSelfiePreview(null);
    setGpsError(null);
    setCameraError(null);
    setOutOfSiteWarning(null);
  };

  // Submit Punch
  const handleSubmitPunch = async (allowFlagged = false) => {
    const isFlaggedAllowed = allowFlagged === true;
    if (!selfiePreview) {
      setCameraError('Live selfie photograph is required.');
      return;
    }
    if (!gpsCoords || gpsCoords.latitude == null) {
      setGpsError('Exact GPS coordinates are required. Please wait for coordinates to lock or enable location access.');
      return;
    }

    setPunchSubmitting(true);
    try {
      const res = await callRpc('punchAttendance', {
        type: punchType,
        project: activeProject || 'General Project',
        selfie: selfiePreview,
        latitude: gpsCoords.latitude,
        longitude: gpsCoords.longitude,
        accuracy: gpsCoords.accuracy,
        address: gpsAddress,
        allow_flagged: isFlaggedAllowed
      });

      setSuccessToast(
        `Punch ${punchType === 'in' ? 'In' : 'Out'} recorded successfully! Status: ${
          res.geoStatus === 'within_radius' ? 'Verified (Within Site Radius)' : 'Flagged (Outside Site Radius)'
        }`
      );
      handleClosePunchModal();
      await loadAttendanceData();
    } catch (err) {
      console.error('Punch submission failed:', err);
      const errMsg = err.message || 'Attendance punch submission failed. Please verify site and network.';
      if (errMsg.includes('PUNCH_BLOCKED')) {
        setOutOfSiteWarning(errMsg.replace('PUNCH_BLOCKED:', '').trim());
        return;
      }
      triggerToast(errMsg, 'error');
    } finally {
      setPunchSubmitting(false);
    }
  };

  // Submit Regularisation Request
  const handleSubmitRegularisation = async (e) => {
    e.preventDefault();
    if (!employeeProfile?.employee_id) {
      triggerToast('Employee profile is not linked to your user account.', 'error');
      return;
    }
    if (!regFormData.reason || !regFormData.reason.trim()) {
      triggerToast('Please provide a reason for regularisation.', 'error');
      return;
    }

    setSubmittingReg(true);
    try {
      await callRpc('submitAttendanceRegularisation', {
        employee_id: employeeProfile.employee_id,
        project: regFormData.project || activeProject || 'General Project',
        date: regFormData.date,
        proposed_punch_in: regFormData.proposed_punch_in ? `${regFormData.date}T${regFormData.proposed_punch_in}:00+05:30` : null,
        proposed_punch_out: regFormData.proposed_punch_out ? `${regFormData.date}T${regFormData.proposed_punch_out}:00+05:30` : null,
        reason: regFormData.reason.trim()
      });

      setSuccessToast('Attendance correction request submitted for management review.');
      setRegModalOpen(false);
      setRegFormData(prev => ({ ...prev, reason: '' }));
      await loadAttendanceData();
    } catch (err) {
      console.error('Regularisation submission error:', err);
      triggerToast(err.message || 'Failed to submit regularisation request.', 'error');
    } finally {
      setSubmittingReg(false);
    }
  };

  // Submit Leave Application
  const handleApplyLeaveSubmit = async (e) => {
    e.preventDefault();
    if (!employeeProfile?.employee_id) {
      triggerToast('Employee profile is not linked to your user account.', 'error');
      return;
    }
    if (!applyLeaveForm.reason || !applyLeaveForm.reason.trim()) {
      triggerToast('Please provide a reason for your leave request.', 'error');
      return;
    }

    setApplyingLeave(true);
    try {
      await callRpc('applyLeave', {
        employee_id: employeeProfile.employee_id,
        leave_type_code: applyLeaveForm.leave_type_code,
        start_date: applyLeaveForm.start_date,
        end_date: applyLeaveForm.end_date,
        is_half_day: applyLeaveForm.is_half_day,
        half_day_type: applyLeaveForm.half_day_type,
        reason: applyLeaveForm.reason.trim()
      });

      setSuccessToast('Leave request submitted successfully for approval.');
      setApplyLeaveModalOpen(false);
      setApplyLeaveForm({
        leave_type_code: 'CL',
        start_date: getISTDateString(),
        end_date: getISTDateString(),
        is_half_day: false,
        half_day_type: 'first_half',
        reason: ''
      });
      await loadAttendanceData();
    } catch (err) {
      console.error('Leave application error:', err);
      triggerToast(err.message || 'Failed to submit leave application.', 'error');
    } finally {
      setApplyingLeave(false);
    }
  };

  // 1-Click Regularisation Request for a specific date
  const handleRequestCorrectionForDate = (date, proj, defaultReason) => {
    setRegFormData({
      date: date || getISTDateString(),
      project: proj || activeProject || 'General Project',
      proposed_punch_in: '09:30',
      proposed_punch_out: '18:30',
      reason: defaultReason || 'Site duty / Missed punch regularisation'
    });
    setRegModalOpen(true);
  };

  // ── Date Range Attendance Register (All Calendar Dates with Punch / Absent / Holiday / Off) ──
  const full30DayRegister = useMemo(() => {
    const recordsMap = new Map();
    (historyRecords || []).forEach(r => {
      if (r.date) recordsMap.set(r.date, r);
    });
    if (todayRecord?.date && !recordsMap.has(todayRecord.date)) {
      recordsMap.set(todayRecord.date, todayRecord);
    }

    const holidaysMap = new Map();
    (companyHolidays || []).forEach(h => {
      if (h.date) holidaysMap.set(h.date, h.title || 'Company Holiday');
    });

    const approvedLeaves = (myLeaveRequests || []).filter(lv => lv.status === 'approved');
    const weeklyOffDayName = (employeeProfile?.weekly_off || 'Sunday').toLowerCase();

    const now = new Date();
    const rows = [];
    const todayStr = getISTDateString(now);
    const startMs = historyStartDate ? Date.parse(`${historyStartDate}T00:00:00Z`) : (now.getTime() - 29 * 86400000);
    const endMs = historyEndDate ? Date.parse(`${historyEndDate}T00:00:00Z`) : Date.parse(`${todayStr}T00:00:00Z`);
    const totalDays = Math.min(366, Math.max(1, Math.round((endMs - startMs) / 86400000) + 1));

    for (let i = 0; i < totalDays; i++) {
      const d = new Date(endMs - i * 86400000);
      const dateStr = d.toISOString().split('T')[0];
      if (dateStr > todayStr) continue;
      let dayName = 'day';
      try {
        dayName = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'long' }).format(d).toLowerCase();
      } catch {
        dayName = d.toLocaleDateString('en-US', { weekday: 'long' }).toLowerCase();
      }
      const isWeeklyOff = dayName === weeklyOffDayName;
      const holidayTitle = holidaysMap.get(dateStr);
      const leave = approvedLeaves.find(lv => dateStr >= lv.start_date && dateStr <= lv.end_date);
      const existingRec = recordsMap.get(dateStr);
      const isToday = dateStr === todayStr;

      if (existingRec && existingRec.punch_in_time) {
        const isAutoClosed = existingRec.punch_out_geo_status === 'auto_closed' ||
          !existingRec.punch_out_time ||
          (existingRec.is_flagged && String(existingRec.flag_reason || '').toLowerCase().includes('missed punch out')) ||
          existingRec.status === 'auto_closed';

        rows.push({
          ...existingRec,
          date: dateStr,
          dayName,
          type: 'punched',
          isAutoClosed
        });
      } else if (holidayTitle) {
        rows.push({
          id: `hol-${dateStr}`,
          date: dateStr,
          dayName,
          project: `Holiday: ${holidayTitle}`,
          punch_in_time: null,
          punch_out_time: null,
          total_hours: null,
          punch_in_geo_status: null,
          status: 'holiday',
          type: 'holiday',
          holiday_title: holidayTitle
        });
      } else if (isWeeklyOff) {
        rows.push({
          id: `off-${dateStr}`,
          date: dateStr,
          dayName,
          project: 'Weekly Off',
          punch_in_time: null,
          punch_out_time: null,
          total_hours: null,
          punch_in_geo_status: null,
          status: 'weekly_off',
          type: 'weekly_off'
        });
      } else if (leave) {
        rows.push({
          id: `lv-${dateStr}`,
          date: dateStr,
          dayName,
          project: `On Leave (${leave.leave_type_name || leave.leave_type_code || 'Approved'})`,
          punch_in_time: null,
          punch_out_time: null,
          total_hours: null,
          punch_in_geo_status: null,
          status: 'on_leave',
          type: 'leave',
          leave
        });
      } else if (isToday) {
        rows.push({
          id: `today-${dateStr}`,
          date: dateStr,
          dayName,
          project: activeProject || 'General Project',
          punch_in_time: null,
          punch_out_time: null,
          total_hours: null,
          punch_in_geo_status: null,
          status: 'not_punched',
          type: 'today'
        });
      } else {
        // Past working day without punch -> ABSENT
        rows.push({
          id: `absent-${dateStr}`,
          date: dateStr,
          dayName,
          project: activeProject || 'General Project',
          punch_in_time: null,
          punch_out_time: null,
          total_hours: 0,
          punch_in_geo_status: null,
          status: 'absent',
          type: 'absent'
        });
      }
    }

    return rows;
  }, [historyRecords, todayRecord, companyHolidays, myLeaveRequests, employeeProfile, activeProject, historyStartDate, historyEndDate]);

  const registerKpis = useMemo(() => {
    let present = 0;
    let absent = 0;
    let missedOut = 0;
    let holidays = 0;
    let weeklyOffs = 0;
    let leaves = 0;

    full30DayRegister.forEach(r => {
      if (r.type === 'punched') {
        if (r.isAutoClosed) missedOut++;
        else present++;
      } else if (r.type === 'absent') {
        absent++;
      } else if (r.type === 'holiday') {
        holidays++;
      } else if (r.type === 'weekly_off') {
        weeklyOffs++;
      } else if (r.type === 'leave') {
        leaves++;
      }
    });

    return { present, absent, missedOut, holidays, weeklyOffs, leaves };
  }, [full30DayRegister]);

  // Status helper
  const renderStatusBadge = (status, isFlagged) => {
    const s = String(status || '').toLowerCase();
    if (isFlagged) {
      return <Badge variant="destructive" className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Flagged</Badge>;
    }
    if (s === 'present' || s === 'checked_in') {
      return <Badge variant="success" className="bg-emerald-500/10 text-emerald-600 border border-emerald-500/30 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> Present</Badge>;
    }
    if (s === 'half_day') {
      return <Badge variant="secondary" className="bg-amber-500/10 text-amber-600 border border-amber-500/30">Half Day</Badge>;
    }
    if (s === 'late') {
      return <Badge variant="outline" className="border-amber-500/50 text-amber-500">Late Arrival</Badge>;
    }
    if (s === 'on_leave') {
      return <Badge variant="secondary">On Leave</Badge>;
    }
    return <Badge variant="secondary" className="text-muted-foreground">Absent</Badge>;
  };

  return (
    <div className="space-y-6">
      {/* ── Header Banner ── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-card border border-border p-4 sm:p-6 rounded-2xl shadow-xs">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500 shrink-0">
            {employeeProfile?.photo_url ? (
              <img src={employeeProfile.photo_url} alt="Profile" className="w-full h-full object-cover rounded-2xl" />
            ) : (
              <User className="w-7 h-7" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold text-foreground">
                {employeeProfile?.name || user?.name || user?.email?.split('@')[0] || 'Employee'}
              </h1>
              <Badge variant="outline" className="text-[11px] font-mono border-amber-500/30 text-amber-500">
                {employeeProfile?.employee_id || 'ID Pending'}
              </Badge>
              {employeeProfile?.status === 'active' && (
                <Badge variant="success" className="bg-emerald-500/10 text-emerald-500 text-[11px] border-emerald-500/30">
                  Active Staff
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5 flex items-center gap-2">
              <span>{employeeProfile?.designation || 'Site Team Member'}</span>
              <span>•</span>
              <span className="flex items-center gap-1 text-foreground font-medium">
                <Building2 className="w-3.5 h-3.5 text-amber-500" />
                {activeProject || 'Assigned to General Operations'}
              </span>
            </p>
          </div>
        </div>

        {/* Live Digital Clock & Refresh */}
        <div className="flex items-center gap-3 w-full sm:w-auto justify-between sm:justify-end">
          <div className="text-right">
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">Live Site Clock</span>
            <span className="text-xl font-mono font-bold text-amber-500 tracking-tight">{currentTime || '--:--:--'}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={loadAttendanceData}
            disabled={loading}
            className="rounded-lg h-10 w-10 p-0 cursor-pointer"
            title="Refresh Data"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-amber-500' : ''}`} />
          </Button>
        </div>
      </div>

      {/* ── Success / Error Alert Toast ── */}
      {successToast && (
        <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
            <span>{successToast}</span>
          </div>
          <button onClick={() => setSuccessToast(null)} className="p-1 hover:text-emerald-300">
            ✕
          </button>
        </div>
      )}
      {errorToast && (
        <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{errorToast}</span>
          </div>
          <button onClick={() => setErrorToast(null)} className="p-1 hover:text-rose-300">
            ✕
          </button>
        </div>
      )}

      {/* ── Navigation Tabs ── */}
      {!hideTabsBar && (
        <div className="flex items-center gap-2 border-b border-border pb-3 flex-wrap">
          <button
            onClick={() => setActiveTab('my_dashboard')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'my_dashboard'
                ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
            }`}
          >
            <LayoutDashboard className="w-3.5 h-3.5" /> My Dashboard
          </button>
          <button
            onClick={() => setActiveTab('punch')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'punch'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Camera className="w-3.5 h-3.5" /> Site Punching Terminal
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'history'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <History className="w-3.5 h-3.5" /> My Attendance
        </button>
        <button
          onClick={() => setActiveTab('regularisations')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'regularisations'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Clock className="w-3.5 h-3.5" /> Regularisations ({regularisations.length})
        </button>
        <button
          onClick={() => setActiveTab('leaves')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'leaves'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" /> Leaves & Balances ({myLeaveRequests.length})
        </button>
        <button
          onClick={() => setActiveTab('comp_off')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'comp_off'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" /> Comp-Off ({compOffSummary?.balance?.available ?? 0})
        </button>
        <button
          onClick={() => setActiveTab('holidays')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'holidays'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Award className="w-3.5 h-3.5" /> Shift & Holidays
        </button>
        <button
          onClick={() => setActiveTab('documents')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'documents'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <FileText className="w-3.5 h-3.5" /> My Documents
        </button>
        <button
          onClick={() => setActiveTab('payslips')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'payslips'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <IndianRupee className="w-3.5 h-3.5" /> My Payslips ({myPayslips.length})
        </button>
        {teamApprovals.totalPending > 0 && (
          <button
            onClick={() => setActiveTab('team_approvals')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'team_approvals'
                ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-amber-500 hover:bg-amber-500/10'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> Team Approvals ({teamApprovals.totalPending})
          </button>
        )}
        <button
          onClick={() => setActiveTab('announcements')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'announcements'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Bell className="w-3.5 h-3.5" /> Notices & Policies ({announcements.length})
        </button>
        <button
          onClick={() => setActiveTab('tax')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'tax'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" /> Tax &amp; Form-16
        </button>
        <button
          onClick={() => setActiveTab('expenses_loans')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'expenses_loans'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Receipt className="w-3.5 h-3.5" /> Expenses &amp; Loans
        </button>
        <button
          onClick={() => setActiveTab('pms')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'pms'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Target className="w-3.5 h-3.5" /> Goals &amp; Appraisals
        </button>
        <button
          onClick={() => setActiveTab('assets')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'assets'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Laptop className="w-3.5 h-3.5" /> My Assets
        </button>
        <button
          onClick={() => setActiveTab('letters')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'letters'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <FileText className="w-3.5 h-3.5" /> HR Letters
        </button>
        <button
          onClick={() => setActiveTab('helpdesk')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'helpdesk'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <LifeBuoy className="w-3.5 h-3.5" /> Helpdesk
        </button>
        <button
          onClick={() => setActiveTab('org_chart')}
          className={`px-4 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'org_chart'
              ? 'bg-card text-foreground border border-border shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
          }`}
        >
          <Network className="w-3.5 h-3.5" /> Org Chart
        </button>
        </div>
      )}

      {/* ── TAB 0: Employee Personal Dashboard ── */}
      {activeTab === 'my_dashboard' && (
        <div className="space-y-6">
          {/* Action Alerts (Missed Punch Out / Manager Pending Approvals) */}
          {(recentMissedPunch && !todayRecord?.punch_in_time) || teamApprovals.totalPending > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {recentMissedPunch && !todayRecord?.punch_in_time && (
                <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-amber-500">Missed Punch-Out on {recentMissedPunch.date}</div>
                      <div className="text-[11px] text-muted-foreground">Submit regularisation to update your worked hours.</div>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setActiveTab('punch')} className="text-xs shrink-0 border-amber-500/40 text-amber-500">
                    Fix Now
                  </Button>
                </div>
              )}
              {teamApprovals.totalPending > 0 && (
                <div className="p-4 rounded-lg bg-primary/10 border border-primary/30 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <CheckCircle2 className="w-4 h-4 text-primary shrink-0" />
                    <div>
                      <div className="text-xs font-bold text-foreground">{teamApprovals.totalPending} Pending Team Approval(s)</div>
                      <div className="text-[11px] text-muted-foreground">Review team leaves, regularisations & Comp-Off requests.</div>
                    </div>
                  </div>
                  <Button size="sm" onClick={() => setActiveTab('team_approvals')} className="text-xs shrink-0">
                    Review Team
                  </Button>
                </div>
              )}
            </div>
          ) : null}

          {/* KPI Summary Row */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Today&apos;s Attendance</span>
                  <Camera className="w-4 h-4 text-amber-500" />
                </div>
                {todayRecord?.punch_in_time && !todayRecord?.punch_out_time ? (
                  <div className="text-sm font-bold text-emerald-500">Checked In ({formatTimeIST(todayRecord.punch_in_time)})</div>
                ) : todayRecord?.punch_out_time ? (
                  <div className="text-sm font-bold text-primary">Completed ({todayRecord.total_hours || 0} hrs)</div>
                ) : (
                  <div className="text-sm font-bold text-amber-500">Not Punched In Yet</div>
                )}
                <Button size="sm" onClick={() => setActiveTab('punch')} className="w-full h-7 text-xs mt-1">
                  {todayRecord?.punch_in_time && !todayRecord?.punch_out_time ? 'Go to Punch Out →' : 'Open Punch Terminal →'}
                </Button>
              </CardContent>
            </Card>

            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">This Month</span>
                  <History className="w-4 h-4 text-emerald-500" />
                </div>
                <div className="text-2xl font-bold text-foreground mt-1">
                  {selfDashboard?.monthStats?.presentDays ?? registerKpis.present} <span className="text-xs font-normal text-muted-foreground">days present</span>
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  {selfDashboard?.monthStats?.halfDays ?? 0} half-day · {selfDashboard?.monthStats?.totalHours ?? 0} hrs logged
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Leave & Comp-Off</span>
                  <Calendar className="w-4 h-4 text-blue-500" />
                </div>
                <div className="text-2xl font-bold text-primary mt-1">
                  {leaveBalances.reduce((s, b) => s + Number(b.balance || 0), 0)} <span className="text-xs font-normal text-muted-foreground">days bal</span>
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Comp-Off: {compOffSummary?.balance?.available ?? selfDashboard?.compOffAvailable ?? 0}d · {myLeaveRequests.filter(r => r.status === 'pending').length} pending
                </div>
              </CardContent>
            </Card>

            <Card className="bg-card border-border shadow-xs">
              <CardContent className="p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Onboarding & Docs</span>
                  <ClipboardCheck className="w-4 h-4 text-purple-500" />
                </div>
                <div className="text-2xl font-bold text-foreground">
                  {selfDashboard?.onboarding?.percent ?? 0}%
                </div>
                <div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-500 transition-all" style={{ width: `${selfDashboard?.onboarding?.percent ?? 0}%` }} />
                </div>
                <button onClick={() => setActiveTab('documents')} className="text-[11px] text-primary hover:underline cursor-pointer">
                  {selfDashboard?.onboarding?.completed ?? 0}/{selfDashboard?.onboarding?.total ?? 10} tasks · Upload Docs →
                </button>
              </CardContent>
            </Card>
          </div>

          {/* Middle Row: Leave Balances + Latest Payslip + Shift Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Leave & Comp-Off Snapshot */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-amber-500" />
                  My Leave Balances
                </CardTitle>
                <Button variant="outline" size="sm" onClick={() => setApplyLeaveModalOpen(true)} className="h-7 text-[11px]">
                  + Apply Leave
                </Button>
              </CardHeader>
              <CardContent className="p-4 space-y-2.5 text-xs">
                {leaveBalances.length === 0 ? (
                  <p className="text-muted-foreground">No leave quotas assigned yet.</p>
                ) : (
                  leaveBalances.map(b => (
                    <div key={b.leave_type_code} className="flex items-center justify-between p-2 rounded-lg bg-muted/30 border border-border/60">
                      <span className="font-medium text-foreground">{b.leave_type_name || b.leave_type_code}</span>
                      <span className="font-bold text-primary">{b.balance} / {b.total_allocated}</span>
                    </div>
                  ))
                )}
                <div className="flex items-center justify-between p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                  <span className="font-medium text-foreground">Comp-Off Earned Balance</span>
                  <span className="font-bold text-emerald-500">{compOffSummary?.balance?.available ?? selfDashboard?.compOffAvailable ?? 0} days</span>
                </div>
              </CardContent>
            </Card>

            {/* Latest Published Payslip Card */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <IndianRupee className="w-4 h-4 text-emerald-500" />
                  Latest Payslip
                </CardTitle>
                <button onClick={() => setActiveTab('payslips')} className="text-[11px] text-primary hover:underline cursor-pointer">
                  View All ({myPayslips.length})
                </button>
              </CardHeader>
              <CardContent className="p-4 text-xs">
                {(() => {
                  const slip = selfDashboard?.latestPayslip || myPayslips[0];
                  if (!slip) {
                    return (
                      <div className="py-6 text-center text-muted-foreground">
                        No published payslips available yet. Your monthly salary slips will appear here once published by HR.
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Period</span>
                        <span className="font-bold text-foreground">
                          {new Date(slip.year, slip.month - 1).toLocaleString('default', { month: 'long' })} {slip.year}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Payable Days</span>
                        <span className="font-mono">{slip.payable_days} / {slip.calendar_days}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Net Paid</span>
                        <span className="text-lg font-bold text-emerald-500">₹{Number(slip.net_salary || 0).toLocaleString('en-IN')}</span>
                      </div>
                      <Button size="sm" onClick={() => generatePayslipPdf(slip, companySettings)} className="w-full gap-1.5 text-xs">
                        <Download className="w-3.5 h-3.5" /> Download Payslip PDF
                      </Button>
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            {/* Assigned Shift & Manager Card */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-500" />
                  My Work Schedule & Reporting
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-2.5 text-xs">
                {(() => {
                  const assignedShift =
                    shifts.find(s => Number(s.id) === Number(employeeProfile?.shift_id)) ||
                    shifts.find(s => Number(s.is_default) === 1) ||
                    shifts[0];
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Primary Site</span>
                        <span className="font-semibold text-foreground">{activeProject || employeeProfile?.primary_project || 'General Project'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Shift Timing</span>
                        <span className="font-bold text-foreground">
                          {assignedShift ? `${assignedShift.name} (${assignedShift.start_time}–${assignedShift.end_time})` : '09:30–18:30'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Weekly Off</span>
                        <span className="font-bold text-primary">{employeeProfile?.weekly_off || 'Sunday'}</span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Reporting Manager</span>
                        <span className="font-medium text-foreground truncate max-w-[160px]">{employeeProfile?.reporting_manager || 'HR / Admin'}</span>
                      </div>
                    </>
                  );
                })()}
              </CardContent>
            </Card>
          </div>

          {/* Bottom Row: Holidays + Team Birthdays + Notices */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Upcoming Holidays */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Award className="w-4 h-4 text-amber-500" />
                  Upcoming Holidays
                </CardTitle>
                <button onClick={() => setActiveTab('holidays')} className="text-[11px] text-primary hover:underline cursor-pointer">
                  Calendar
                </button>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                {(selfDashboard?.upcomingHolidays || companyHolidays.slice(0, 4)).length === 0 ? (
                  <p className="text-muted-foreground py-3 text-center">No upcoming holidays scheduled.</p>
                ) : (
                  (selfDashboard?.upcomingHolidays || companyHolidays.slice(0, 4)).map(h => (
                    <div key={h.id} className="flex items-center justify-between p-2 rounded-lg bg-muted/30">
                      <div>
                        <div className="font-semibold text-foreground">{h.title}</div>
                        <div className="text-[11px] text-muted-foreground capitalize">{h.type || 'Holiday'}</div>
                      </div>
                      <span className="font-mono font-bold text-primary">{h.date}</span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Colleague Birthdays */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Cake className="w-4 h-4 text-pink-500" />
                  Team Birthdays (Next 30 Days)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                {!(selfDashboard?.upcomingBirthdays?.length) ? (
                  <p className="text-muted-foreground py-3 text-center">No upcoming team birthdays in the next 30 days.</p>
                ) : (
                  selfDashboard.upcomingBirthdays.map(b => (
                    <div key={b.employee_id} className="flex items-center justify-between p-2 rounded-lg bg-muted/30">
                      <div>
                        <div className="font-semibold text-foreground">{b.name}</div>
                        <div className="text-[11px] text-muted-foreground">{b.department} · {b.designation}</div>
                      </div>
                      <Badge variant="outline" className={b.is_today ? 'text-pink-500 border-pink-500/40 font-bold' : 'text-[11px]'}>
                        {b.is_today ? 'Today!' : `In ${b.days_away}d (${b.birthday_mmdd})`}
                      </Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Recent Notices */}
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Bell className="w-4 h-4 text-primary" />
                  HR Notices & Policies
                </CardTitle>
                <button onClick={() => setActiveTab('announcements')} className="text-[11px] text-primary hover:underline cursor-pointer">
                  All ({announcements.length})
                </button>
              </CardHeader>
              <CardContent className="p-4 space-y-2 text-xs">
                {announcements.length === 0 ? (
                  <p className="text-muted-foreground py-3 text-center">No active announcements.</p>
                ) : (
                  announcements.slice(0, 3).map(ann => (
                    <div key={ann.id} className="p-2.5 rounded-lg bg-muted/30 space-y-1">
                      <div className="font-semibold text-foreground">{ann.title}</div>
                      <p className="text-[11px] text-muted-foreground line-clamp-2">{ann.content}</p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ── TAB 1: Punch Terminal ── */}
      {activeTab === 'punch' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Main Action Terminal Card */}
          <div className="lg:col-span-2 space-y-6">
            <Card className="bg-card border-border shadow-xs overflow-hidden">
              <CardHeader className="border-b border-border py-4 px-4 sm:px-6 bg-muted/20">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-amber-500" />
                    <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider">
                      Today&apos;s Geo-Punch Status
                    </CardTitle>
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">
                    {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })}
                  </span>
                </div>
              </CardHeader>

              <CardContent className="p-4 sm:p-6 space-y-4 sm:space-y-6">
                {/* Missed Punch Out Notification Banner */}
                {recentMissedPunch && !todayRecord?.punch_in_time && (
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-500 flex items-center justify-center shrink-0">
                        <AlertTriangle className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-xs font-bold text-amber-500">
                          Missed Punch Out on {recentMissedPunch.date}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          Shift started at {formatTimeIST(recentMissedPunch.punch_in_time)} IST was auto-closed as incomplete shift. Today is ready for fresh punch-in.
                        </div>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setRegFormData({
                          date: recentMissedPunch.date,
                          project: recentMissedPunch.project || activeProject,
                          proposed_punch_in: '09:00',
                          proposed_punch_out: '18:00',
                          reason: 'Forgot to punch out on site'
                        });
                        setRegModalOpen(true);
                      }}
                      className="text-xs border-amber-500/40 text-amber-500 hover:bg-amber-500/10 shrink-0"
                    >
                      Regularise Incomplete Shift
                    </Button>
                  </div>
                )}

                {/* Status Summary Banner */}
                <div className="p-5 rounded-2xl bg-muted/30 border border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">Deployment Status</span>
                    <div className="flex items-center gap-2 mt-1">
                      {todayRecord?.punch_in_time && !todayRecord?.punch_out_time ? (
                        <div className="flex items-center gap-2 text-emerald-500 font-bold text-base flex-wrap">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                          Checked In &amp; Active On-Site
                          {todayRecord.date && todayRecord.date !== getISTDateString(new Date()) && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/30">
                              Overnight Shift (Started {todayRecord.date})
                            </span>
                          )}
                        </div>
                      ) : todayRecord?.punch_out_time ? (
                        <div className="flex items-center gap-2 text-primary font-bold text-base">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                          Shift Completed ({todayRecord.total_hours || 0} Hours Recorded)
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 text-amber-500 font-bold text-base">
                          <Clock className="w-4 h-4" />
                          Not Checked In Yet
                        </div>
                      )}
                    </div>
                  </div>

                  {todayRecord && (
                    <div className="flex items-center gap-2">
                      {renderStatusBadge(todayRecord.status, todayRecord.is_flagged)}
                      {todayRecord.punch_in_geo_status === 'within_radius' ? (
                        <Badge variant="outline" className="text-emerald-500 border-emerald-500/30 flex items-center gap-1 text-[11px]">
                          <ShieldCheck className="w-3 h-3" /> Geofence Verified
                        </Badge>
                      ) : todayRecord.punch_in_geo_status ? (
                        <Badge variant="destructive" className="flex items-center gap-1 text-[11px]">
                          <ShieldAlert className="w-3 h-3" /> Outside Site Radius
                        </Badge>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* Time & Duration Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Punch In Card */}
                  <div className="p-4 rounded-lg bg-card border border-border flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Punch In Time
                        </span>
                        {todayRecord?.punch_in_selfie && (
                          <button
                            onClick={() => setViewSelfieModal({ title: 'Punch In Selfie', src: todayRecord.punch_in_selfie })}
                            className="text-[11px] text-amber-500 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Camera className="w-3 h-3" /> Selfie
                          </button>
                        )}
                      </div>
                      <span className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
                        {todayRecord?.punch_in_time ? formatTimeIST(todayRecord.punch_in_time) : '--:--'}
                      </span>
                    </div>

                    {todayRecord?.punch_in_time && (
                      <div className="mt-3 pt-2.5 border-t border-border/60 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground font-semibold flex items-center gap-1 text-[11px]">
                            <MapPin className="w-3 h-3 text-emerald-500" /> In Location:
                          </span>
                          {todayRecord.punch_in_latitude != null && (
                            <button
                              onClick={() => setViewMapModal({
                                lat: todayRecord.punch_in_latitude,
                                lng: todayRecord.punch_in_longitude,
                                address: todayRecord.punch_in_address || todayRecord.project,
                                title: `Punch In Location — ${todayRecord.date}`
                              })}
                              className="text-primary hover:underline text-[11px] font-semibold flex items-center gap-0.5 cursor-pointer"
                            >
                              View Map
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-foreground font-medium truncate" title={todayRecord.punch_in_address}>
                          {todayRecord.punch_in_address || (todayRecord.punch_in_latitude != null ? `${todayRecord.punch_in_latitude.toFixed(5)}, ${todayRecord.punch_in_longitude.toFixed(5)}` : 'GPS Verified')}
                        </p>
                        {todayRecord.punch_in_accuracy != null && (
                          <div className="text-[11px] font-mono text-muted-foreground">
                            Precision: ±{todayRecord.punch_in_accuracy}m
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Punch Out Card */}
                  <div className="p-4 rounded-lg bg-card border border-border flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                          Punch Out Time
                        </span>
                        {todayRecord?.punch_out_selfie && (
                          <button
                            onClick={() => setViewSelfieModal({ title: 'Punch Out Selfie', src: todayRecord.punch_out_selfie })}
                            className="text-[11px] text-amber-500 hover:underline flex items-center gap-1 cursor-pointer"
                          >
                            <Camera className="w-3 h-3" /> Selfie
                          </button>
                        )}
                      </div>
                      <span className="text-lg font-bold font-mono text-indigo-600 dark:text-indigo-400">
                        {todayRecord?.punch_out_time ? formatTimeIST(todayRecord.punch_out_time) : '--:--'}
                      </span>
                    </div>

                    {todayRecord?.punch_out_time && (
                      <div className="mt-3 pt-2.5 border-t border-border/60 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-muted-foreground font-semibold flex items-center gap-1 text-[11px]">
                            <MapPin className="w-3 h-3 text-amber-500" /> Out Location:
                          </span>
                          {todayRecord.punch_out_latitude != null && (
                            <button
                              onClick={() => setViewMapModal({
                                lat: todayRecord.punch_out_latitude,
                                lng: todayRecord.punch_out_longitude,
                                address: todayRecord.punch_out_address || todayRecord.project,
                                title: `Punch Out Location — ${todayRecord.date}`
                              })}
                              className="text-primary hover:underline text-[11px] font-semibold flex items-center gap-0.5 cursor-pointer"
                            >
                              View Map
                            </button>
                          )}
                        </div>
                        <p className="text-[11px] text-foreground font-medium truncate" title={todayRecord.punch_out_address}>
                          {todayRecord.punch_out_address || (todayRecord.punch_out_latitude != null ? `${todayRecord.punch_out_latitude.toFixed(5)}, ${todayRecord.punch_out_longitude.toFixed(5)}` : 'GPS Verified')}
                        </p>
                        {todayRecord.punch_out_accuracy != null && (
                          <div className="text-[11px] font-mono text-muted-foreground">
                            Precision: ±{todayRecord.punch_out_accuracy}m
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Shift Duration Card */}
                  <div className="p-4 rounded-lg bg-card border border-border flex flex-col justify-between">
                    <div>
                      <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block mb-1">
                        Shift Duration
                      </span>
                      <span className="text-lg font-bold font-mono text-amber-500">
                        {todayRecord?.total_hours ? `${todayRecord.total_hours} hrs` : (
                          todayRecord?.punch_in_time ? 'In Progress' : '0.0 hrs'
                        )}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-3 pt-2.5 border-t border-border/60">
                      Standard shift: 8.0 hrs • Real-time duration
                    </p>
                  </div>
                </div>

                {/* Big Punch Buttons */}
                <div className="pt-2">
                  {isOvernightShift && todayRecord?.punch_in_time && !todayRecord?.punch_out_time ? (
                    <div className="space-y-3">
                      <Button
                        onClick={() => handleOpenPunchModal('out')}
                        className="w-full py-6 text-sm font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl shadow-lg shadow-amber-950/20 flex items-center justify-center gap-3 cursor-pointer transition-all active:scale-[0.99]"
                      >
                        <CheckCircle2 className="w-5 h-5" />
                        <span>END OVERNIGHT SHIFT — PUNCH OUT WITH SELFIE & GPS</span>
                      </Button>
                      <div className="text-center">
                        <button
                          type="button"
                          onClick={() => handleOpenPunchModal('in')}
                          className="text-xs text-muted-foreground hover:text-amber-500 underline font-medium cursor-pointer"
                        >
                          Or close yesterday&apos;s shift &amp; Start Today&apos;s Fresh Shift →
                        </button>
                      </div>
                    </div>
                  ) : !todayRecord?.punch_in_time ? (
                    <Button
                      onClick={() => handleOpenPunchModal('in')}
                      className="w-full py-6 text-sm font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-2xl shadow-lg shadow-emerald-950/20 flex items-center justify-center gap-3 cursor-pointer transition-all active:scale-[0.99]"
                    >
                      <Camera className="w-5 h-5" />
                      <span>START SHIFT — PUNCH IN WITH SELFIE & GPS</span>
                    </Button>
                  ) : !todayRecord?.punch_out_time ? (
                    <div className="space-y-3">
                      <Button
                        onClick={() => handleOpenPunchModal('out')}
                        className="w-full py-6 text-sm font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-2xl shadow-lg shadow-amber-950/20 flex items-center justify-center gap-3 cursor-pointer transition-all active:scale-[0.99]"
                      >
                        <CheckCircle2 className="w-5 h-5" />
                        <span>END SHIFT — PUNCH OUT WITH SELFIE & GPS</span>
                      </Button>
                      {isOvernightShift && (
                        <Button
                          variant="outline"
                          onClick={() => handleOpenPunchModal('in')}
                          className="w-full py-3 text-xs font-semibold border-amber-500/40 text-amber-500 hover:bg-amber-500/10 rounded-lg flex items-center justify-center gap-2"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Close Yesterday & Start Today's Shift (Punch In)</span>
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="text-center p-4 rounded-2xl bg-muted/40 border border-border space-y-2">
                      <p className="text-xs font-semibold text-muted-foreground">
                        You have already completed your primary shift for today.
                      </p>
                      <div className="flex items-center justify-center gap-3">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenPunchModal('out')}
                          className="text-xs"
                        >
                          <RotateCcw className="w-3.5 h-3.5 mr-1 text-amber-500" /> Update Punch Out
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setRegModalOpen(true)}
                          className="text-xs"
                        >
                          Request Regularisation
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Site & Geofence Context Card */}
          <div className="space-y-6">
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="border-b border-border py-3.5 px-6">
                <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-amber-500" />
                  Assigned Project Site
                </CardTitle>
              </CardHeader>
              <CardContent className="p-6 space-y-4">
                <div className="p-3.5 rounded-lg bg-muted/40 border border-border">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">
                      Allocated Site / Project
                    </span>
                    <Badge variant="outline" className="text-emerald-600 bg-emerald-500/10 border-emerald-500/30 text-[11px] font-medium">
                      Auto-Assigned
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-sm font-bold text-foreground">
                    <Building2 className="w-4 h-4 text-amber-500 shrink-0" />
                    <span className="truncate">{activeProject || 'General Project'}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">
                    Attendance will automatically be punched for your allocated site without manual selection.
                  </p>
                </div>

                <div className="p-4 rounded-lg bg-muted/40 border border-border space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-foreground">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    Security Verification Rules
                  </div>
                  <ul className="text-[11px] text-muted-foreground space-y-1 list-disc list-inside">
                    <li>Selfie must be taken live using your camera (no gallery uploads).</li>
                    <li>Device GPS coordinates are verified against the project boundary.</li>
                    <li>Timestamp is securely recorded by PTS backend servers.</li>
                    <li>Punches outside the site boundary are flagged for manager audit.</li>
                  </ul>
                </div>

                <div className="pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setRegModalOpen(true)}
                    className="w-full text-xs font-medium"
                  >
                    <Clock className="w-3.5 h-3.5 mr-1.5 text-amber-500" />
                    Missed a Punch? Request Regularisation
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ── TAB 2: Personal Attendance History (Full 30-Day Calendar Register) ── */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          {/* KPI Summary for past 30 days */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <Card className="p-3 bg-emerald-500/5 border-emerald-500/20">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Present</span>
              <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{registerKpis.present}</div>
              <span className="text-[11px] text-muted-foreground">Punched shifts</span>
            </Card>
            <Card className="p-3 bg-rose-500/5 border-rose-500/20">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Absent</span>
              <div className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-1">{registerKpis.absent}</div>
              <span className="text-[11px] text-muted-foreground">No punch on duty</span>
            </Card>
            <Card className="p-3 bg-amber-500/5 border-amber-500/20">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Missed Out</span>
              <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-1">{registerKpis.missedOut}</div>
              <span className="text-[11px] text-muted-foreground">Incomplete shifts</span>
            </Card>
            <Card className="p-3 bg-blue-500/5 border-blue-500/20">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Weekly Off</span>
              <div className="text-xl font-bold text-blue-600 dark:text-blue-400 mt-1">{registerKpis.weeklyOffs}</div>
              <span className="text-[11px] text-muted-foreground">{employeeProfile?.weekly_off || 'Sundays'}</span>
            </Card>
            <Card className="p-3 bg-purple-500/5 border-purple-500/20">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Holidays</span>
              <div className="text-xl font-bold text-purple-600 dark:text-purple-400 mt-1">{registerKpis.holidays}</div>
              <span className="text-[11px] text-muted-foreground">Company off</span>
            </Card>
            <Card className="p-3 bg-teal-500/5 border-teal-500/20">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">On Leave</span>
              <div className="text-xl font-bold text-teal-600 dark:text-teal-400 mt-1">{registerKpis.leaves}</div>
              <span className="text-[11px] text-muted-foreground">Approved leaves</span>
            </Card>
          </div>

          <Card className="bg-card border-border shadow-xs">
            <CardHeader className="border-b border-border py-3.5 px-4 sm:px-6 flex flex-wrap items-center justify-between gap-3">
              <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                <History className="w-4 h-4 text-amber-500" />
                Attendance Register
              </CardTitle>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="flex flex-wrap items-center gap-1.5 text-xs w-full sm:w-auto">
                  <span className="text-muted-foreground font-medium">From</span>
                  <Input
                    type="date"
                    value={historyStartDate}
                    max={historyEndDate}
                    onChange={async (e) => {
                      const v = e.target.value;
                      setHistoryStartDate(v);
                      if (v && historyEndDate) {
                        const rows = await callRpc('getMyAttendanceHistory', { startDate: v, endDate: historyEndDate }).catch(() => []);
                        if (Array.isArray(rows)) setHistoryRecords(rows);
                      }
                    }}
                    className="h-8 text-xs w-[130px] sm:w-36"
                  />
                  <span className="text-muted-foreground font-medium">To</span>
                  <Input
                    type="date"
                    value={historyEndDate}
                    min={historyStartDate}
                    onChange={async (e) => {
                      const v = e.target.value;
                      setHistoryEndDate(v);
                      if (historyStartDate && v) {
                        const rows = await callRpc('getMyAttendanceHistory', { startDate: historyStartDate, endDate: v }).catch(() => []);
                        if (Array.isArray(rows)) setHistoryRecords(rows);
                      }
                    }}
                    className="h-8 text-xs w-[130px] sm:w-36"
                  />
                </div>
                <Button variant="outline" size="sm" onClick={() => setRegModalOpen(true)} className="h-8 text-xs">
                  <Clock className="w-3.5 h-3.5 mr-1 text-amber-500" /> Request Correction
                </Button>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Project / Site</TableHead>
                      <TableHead>Punch In</TableHead>
                      <TableHead>Punch Out</TableHead>
                      <TableHead>Duration</TableHead>
                      <TableHead>Geo Status</TableHead>
                      <TableHead>Verification</TableHead>
                      <TableHead>Status & Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {full30DayRegister.map(rec => (
                      <TableRow key={rec.id || rec.date} className={rec.type === 'today' ? 'bg-amber-500/5 font-medium' : ''}>
                        {/* Date column */}
                        <TableCell className="text-xs whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-foreground font-mono">{rec.date}</span>
                            <span className="text-[11px] text-muted-foreground uppercase font-medium">({rec.dayName?.slice(0, 3)})</span>
                            {rec.type === 'today' && (
                              <span className="text-[11px] bg-amber-500/20 text-amber-700 dark:text-amber-400 px-1 py-0.2 rounded font-bold">
                                Today
                              </span>
                            )}
                          </div>
                        </TableCell>

                        {/* Project / Site */}
                        <TableCell className="text-xs whitespace-nowrap">
                          {rec.type === 'holiday' ? (
                            <span className="text-purple-600 dark:text-purple-400 font-semibold">{rec.project}</span>
                          ) : rec.type === 'weekly_off' ? (
                            <span className="text-muted-foreground italic font-medium">Weekly Off</span>
                          ) : rec.type === 'leave' ? (
                            <span className="text-teal-600 dark:text-teal-400 font-semibold">{rec.project}</span>
                          ) : (
                            <span className="font-medium text-foreground">{rec.project}</span>
                          )}
                        </TableCell>

                        {/* Punch In */}
                        <TableCell className="text-xs font-mono whitespace-nowrap">
                          {rec.punch_in_time ? formatTimeIST(rec.punch_in_time) : '—'}
                        </TableCell>

                        {/* Punch Out (no fake fabricated time) */}
                        <TableCell className="text-xs font-mono whitespace-nowrap">
                          {rec.isAutoClosed ? (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold text-[11px] bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                              Missed Out
                            </span>
                          ) : rec.punch_out_time ? (
                            formatTimeIST(rec.punch_out_time)
                          ) : (
                            '—'
                          )}
                        </TableCell>

                        {/* Duration */}
                        <TableCell className="text-xs font-mono whitespace-nowrap">
                          {rec.isAutoClosed ? (
                            <span className="text-muted-foreground text-[11px]">—</span>
                          ) : rec.total_hours ? (
                            <span className="font-bold text-amber-500">{rec.total_hours}h</span>
                          ) : rec.type === 'absent' ? (
                            <span className="text-rose-500">0h</span>
                          ) : (
                            '—'
                          )}
                        </TableCell>

                        {/* Geo Status */}
                        <TableCell className="text-xs whitespace-nowrap">
                          {rec.punch_in_geo_status === 'within_radius' ? (
                            <span className="text-emerald-500 font-medium">Inside Site</span>
                          ) : rec.punch_in_geo_status ? (
                            <span className="text-rose-500 font-medium">Outside Site</span>
                          ) : (
                            '—'
                          )}
                        </TableCell>

                        {/* Verification */}
                        <TableCell className="text-xs whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {rec.punch_in_selfie && (
                              <button
                                onClick={() => setViewSelfieModal({ title: `Punch In Selfie: ${rec.date} (${rec.project})`, src: rec.punch_in_selfie })}
                                title="View Punch In Selfie"
                                className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                              >
                                <Camera className="w-3.5 h-3.5 text-emerald-500" />
                                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">In</span>
                              </button>
                            )}
                            {rec.punch_out_selfie && !rec.isAutoClosed && (
                              <button
                                onClick={() => setViewSelfieModal({ title: `Punch Out Selfie: ${rec.date} (${rec.project})`, src: rec.punch_out_selfie })}
                                title="View Punch Out Selfie"
                                className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                              >
                                <Camera className="w-3.5 h-3.5 text-indigo-500" />
                                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">Out</span>
                              </button>
                            )}
                            {rec.punch_in_latitude != null && (
                              <button
                                onClick={() => setViewMapModal({
                                  lat: rec.punch_in_latitude,
                                  lng: rec.punch_in_longitude,
                                  address: rec.punch_in_address || rec.project,
                                  title: `Punch In Location: ${rec.date} (${rec.project})`
                                })}
                                title="View Punch In Location Map"
                                className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                              >
                                <MapPin className="w-3.5 h-3.5 text-emerald-500" />
                                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">In Map</span>
                              </button>
                            )}
                            {rec.punch_out_latitude != null && !rec.isAutoClosed && (
                              <button
                                onClick={() => setViewMapModal({
                                  lat: rec.punch_out_latitude,
                                  lng: rec.punch_out_longitude,
                                  address: rec.punch_out_address || rec.project,
                                  title: `Punch Out Location: ${rec.date} (${rec.project})`
                                })}
                                title="View Punch Out Location Map"
                                className="px-1.5 py-1 rounded bg-muted hover:bg-muted/80 text-foreground cursor-pointer flex items-center gap-1 text-[11px]"
                              >
                                <MapPin className="w-3.5 h-3.5 text-indigo-500" />
                                <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400">Out Map</span>
                              </button>
                            )}
                            {!rec.punch_in_selfie && !rec.punch_in_latitude && '—'}
                          </div>
                        </TableCell>

                        {/* Status & Action */}
                        <TableCell className="whitespace-nowrap">
                          {rec.isAutoClosed ? (
                            <div className="flex items-center gap-1.5">
                              <Badge variant="destructive" className="bg-amber-500/10 text-amber-600 border border-amber-500/30 text-[11px]">
                                Missed Out
                              </Badge>
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => handleRequestCorrectionForDate(rec.date, rec.project, 'Missed punch out on site')}
                                className="h-6 text-[11px] px-2 border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
                              >
                                Regularise
                              </Button>
                            </div>
                          ) : rec.type === 'holiday' ? (
                            <Badge className="bg-purple-500/10 text-purple-600 border border-purple-500/30 text-[11px]">
                              Holiday
                            </Badge>
                          ) : rec.type === 'weekly_off' ? (
                            <Badge className="bg-blue-500/10 text-blue-600 border border-blue-500/30 text-[11px]">
                              Weekly Off
                            </Badge>
                          ) : rec.type === 'leave' ? (
                            <Badge className="bg-teal-500/10 text-teal-600 border border-teal-500/30 text-[11px]">
                              On Leave
                            </Badge>
                          ) : rec.type === 'today' ? (
                            <Badge variant="outline" className="border-amber-500/40 text-amber-500 text-[11px]">
                              Pending Punch
                            </Badge>
                          ) : rec.type === 'absent' ? (
                            <div className="flex items-center gap-1.5">
                              <Badge variant="destructive" className="bg-rose-500/10 text-rose-600 border border-rose-500/30 text-[11px]">
                                Absent
                              </Badge>
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => handleRequestCorrectionForDate(rec.date, activeProject, 'Absent on site / Missed punch')}
                                className="h-6 text-[11px] px-2 border-amber-500/40 text-amber-600 hover:bg-amber-500/10"
                              >
                                Regularise
                              </Button>
                            </div>
                          ) : (
                            renderStatusBadge(rec.status, rec.is_flagged)
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── TAB 3: Regularisation Requests ── */}
      {activeTab === 'regularisations' && (
        <Card className="bg-card border-border shadow-xs">
          <CardHeader className="border-b border-border py-3.5 px-6 flex items-center justify-between">
            <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500" />
              My Attendance Regularisation Requests
            </CardTitle>
            <Button size="sm" onClick={() => setRegModalOpen(true)} className="text-xs">
              + New Correction Request
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {regularisations.length === 0 ? (
              <div className="text-center py-12 text-muted-foreground text-xs">
                No regularisation requests submitted yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Target Date</TableHead>
                      <TableHead>Project</TableHead>
                      <TableHead>Proposed In</TableHead>
                      <TableHead>Proposed Out</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead>Manager Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {regularisations.map(reg => (
                      <TableRow key={reg.id}>
                        <TableCell className="text-xs font-semibold text-foreground whitespace-nowrap">
                          {reg.date}
                        </TableCell>
                        <TableCell className="text-xs font-medium text-foreground whitespace-nowrap">
                          {reg.project}
                        </TableCell>
                        <TableCell className="text-xs font-mono whitespace-nowrap">
                          {reg.proposed_punch_in ? formatTimeIST(reg.proposed_punch_in) : '—'}
                        </TableCell>
                        <TableCell className="text-xs font-mono whitespace-nowrap">
                          {reg.proposed_punch_out ? formatTimeIST(reg.proposed_punch_out) : '—'}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                          {reg.reason}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {reg.status === 'approved' ? (
                            <Badge variant="success" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30">
                              Approved
                            </Badge>
                          ) : reg.status === 'rejected' ? (
                            <Badge variant="destructive">Rejected</Badge>
                          ) : (
                            <Badge variant="outline" className="border-amber-500/40 text-amber-500">
                              Pending Review
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                          {reg.reviewer_notes || '—'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── TAB 4: Leaves & Balances ── */}
      {activeTab === 'leaves' && (
        <div className="space-y-6">
          {/* Balance Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
            {leaveBalances.length === 0 ? (
              <div className="col-span-full p-4 rounded-lg border border-border bg-card text-xs text-muted-foreground">
                Leave balances are allocated automatically upon profile confirmation.
              </div>
            ) : (
              leaveBalances.map(bal => (
                <Card key={bal.id} className="bg-card border-border shadow-xs">
                  <CardContent className="p-4">
                    <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                      {bal.leave_type_name || bal.leave_type_code}
                    </span>
                    <div className="text-2xl font-bold mt-1 text-primary">{bal.balance}</div>
                    <span className="text-[11px] text-muted-foreground">
                      {bal.used} used • {bal.total_allocated} total
                    </span>
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          {/* Leave Requests History */}
          <Card className="bg-card border-border shadow-xs">
            <CardHeader className="border-b border-border py-3.5 px-6 flex items-center justify-between">
              <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-500" />
                My Leave Requests
              </CardTitle>
              <Button size="sm" onClick={() => setApplyLeaveModalOpen(true)} className="text-xs">
                + Apply Leave
              </Button>
            </CardHeader>
            <CardContent className="p-0">
              {myLeaveRequests.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground text-xs">
                  No leave applications submitted yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Leave Type</TableHead>
                        <TableHead>Dates</TableHead>
                        <TableHead>Days</TableHead>
                        <TableHead>Applied On</TableHead>
                        <TableHead>Reason</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Approver Remarks</TableHead>
                        <TableHead className="text-right">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {myLeaveRequests.map(lv => (
                        <TableRow key={lv.id}>
                          <TableCell className="text-xs font-semibold text-foreground">
                            {lv.leave_type_name || lv.leave_type_code}
                          </TableCell>
                          <TableCell className="text-xs font-mono">
                            {lv.start_date} to {lv.end_date}
                          </TableCell>
                          <TableCell className="text-xs font-bold">
                            {lv.total_days} {lv.total_days === 1 ? 'day' : 'days'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground font-mono">
                            {(lv.created_at || lv.applied_at) ? new Date(lv.created_at || lv.applied_at).toLocaleDateString('en-IN') : '—'}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                            {lv.reason}
                          </TableCell>
                          <TableCell>
                            {lv.status === 'approved' ? (
                              <Badge variant="success" className="bg-emerald-500/10 text-emerald-500 border-emerald-500/30">
                                Approved
                              </Badge>
                            ) : lv.status === 'rejected' ? (
                              <Badge variant="destructive">Rejected</Badge>
                            ) : lv.status === 'cancelled' ? (
                              <Badge variant="outline" className="border-border text-muted-foreground">
                                Cancelled
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="border-amber-500/40 text-amber-500">
                                {lv.approval_stage === 'pending_l2' ? 'Pending HR (L2)' : 'Pending'}
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground max-w-xs truncate">
                            {lv.review_remarks || '—'}
                          </TableCell>
                          <TableCell className="text-right">
                            {lv.status === 'pending' && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={teamReviewBusyKey === `cancel-${lv.id}`}
                                onClick={async () => {
                                  const ok = await confirmDialog({
                                    title: 'Cancel leave request',
                                    message: 'Cancel this pending leave request?',
                                    confirmLabel: 'Cancel leave',
                                    variant: 'destructive'
                                  });
                                  if (!ok) return;
                                  setTeamReviewBusyKey(`cancel-${lv.id}`);
                                  try {
                                    await callRpc('cancelLeaveRequest', { request_id: lv.id });
                                    setSuccessToast('Leave request cancelled.');
                                    await loadAttendanceData();
                                  } catch (err) {
                                    triggerToast(err.message || 'Failed to cancel leave request', 'error');
                                  } finally {
                                    setTeamReviewBusyKey('');
                                  }
                                }}
                                className="h-7 px-2 text-xs text-rose-500 border-rose-500/30"
                              >
                                {teamReviewBusyKey === `cancel-${lv.id}` ? '...' : 'Cancel'}
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── TAB 5: Shift & Holidays ── */}
      {activeTab === 'holidays' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Clock className="w-4 h-4 text-amber-500" />
                  My Working Shift & Weekly Off
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 space-y-3 text-xs">
                {(() => {
                  const assignedShift =
                    shifts.find(s => Number(s.id) === Number(employeeProfile?.shift_id)) ||
                    shifts.find(s => Number(s.is_default) === 1) ||
                    shifts[0];
                  return (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Assigned Shift:</span>
                        <span className="font-bold text-foreground">
                          {assignedShift
                            ? `${assignedShift.name} (${assignedShift.start_time} - ${assignedShift.end_time})`
                            : 'General Shift (09:30 - 18:30)'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Standard Hours:</span>
                        <span className="font-semibold text-foreground">
                          {assignedShift?.full_day_hours ?? 8.5} hrs / day
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Grace Period:</span>
                        <span className="font-medium text-foreground">
                          {assignedShift?.grace_minutes ?? 15} minutes
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Weekly Off:</span>
                        <span className="font-bold text-primary">{employeeProfile?.weekly_off || 'Sunday'}</span>
                      </div>
                    </>
                  );
                })()}
              </CardContent>
            </Card>

            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="p-4 border-b border-border flex flex-row items-center justify-between">
                <CardTitle className="text-xs font-bold uppercase tracking-wider flex items-center gap-2">
                  <Award className="w-4 h-4 text-amber-500" />
                  Official Company Holidays ({companyHolidays.length})
                </CardTitle>
                <Select
                  value={holidayYearFilter}
                  onChange={(e) => setHolidayYearFilter(Number(e.target.value))}
                  className="h-7 text-xs w-24"
                >
                  {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(y => (
                    <option key={y} value={y}>{y}</option>
                  ))}
                </Select>
              </CardHeader>
              <CardContent className="p-0 max-h-80 overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Holiday</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Day</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {companyHolidays.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-6 text-xs text-muted-foreground">
                          No holidays configured for {holidayYearFilter}.
                        </TableCell>
                      </TableRow>
                    ) : (
                      companyHolidays.map(h => (
                        <TableRow key={h.id}>
                          <TableCell>
                            <div className="text-xs font-semibold text-foreground">{h.title}</div>
                            {h.description && <div className="text-[11px] text-muted-foreground">{h.description}</div>}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="text-[11px] capitalize">{h.type || 'national'}</Badge>
                          </TableCell>
                          <TableCell className="text-xs font-mono">{h.date}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {new Date(`${h.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' })}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* ── TAB 5B: Compensatory Off (Comp-Off) ── */}
      {activeTab === 'comp_off' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3.5">
            <Card className="bg-card border-border shadow-xs"><CardContent className="p-4">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Available Balance</span>
              <div className="text-2xl font-bold mt-1 text-emerald-500">{compOffSummary?.balance?.available ?? 0}</div>
            </CardContent></Card>
            <Card className="bg-card border-border shadow-xs"><CardContent className="p-4">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Earned Total</span>
              <div className="text-2xl font-bold mt-1 text-primary">{compOffSummary?.balance?.earned ?? 0}</div>
            </CardContent></Card>
            <Card className="bg-card border-border shadow-xs"><CardContent className="p-4">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Utilised</span>
              <div className="text-2xl font-bold mt-1 text-blue-500">{compOffSummary?.balance?.utilised ?? 0}</div>
            </CardContent></Card>
            <Card className="bg-card border-border shadow-xs"><CardContent className="p-4">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Pending Approval</span>
              <div className="text-2xl font-bold mt-1 text-amber-500">{compOffSummary?.balance?.pending ?? 0}</div>
            </CardContent></Card>
            <Card className="bg-card border-border shadow-xs"><CardContent className="p-4">
              <span className="text-[11px] font-semibold text-muted-foreground uppercase">Expired</span>
              <div className="text-2xl font-bold mt-1 text-muted-foreground">{compOffSummary?.balance?.expired ?? 0}</div>
            </CardContent></Card>
          </div>

          <Card className="bg-card border-border shadow-xs">
            <CardHeader className="border-b border-border py-3.5 px-6 flex flex-row items-center justify-between">
              <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
                <Calendar className="w-4 h-4 text-amber-500" />
                My Compensatory Off Requests
              </CardTitle>
              <Button size="sm" onClick={() => setCompOffModalOpen(true)} className="text-xs">
                + Request Comp-Off Credit
              </Button>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Worked Date</TableHead>
                    <TableHead>Work Type</TableHead>
                    <TableHead>Hours</TableHead>
                    <TableHead>Credit Days</TableHead>
                    <TableHead>Expires On</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Remarks</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(compOffSummary?.requests || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-10 text-xs text-muted-foreground">
                        No Comp-Off requests recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    compOffSummary.requests.map(req => (
                      <TableRow key={req.id}>
                        <TableCell className="text-xs font-mono">{req.worked_date}</TableCell>
                        <TableCell className="text-xs capitalize">{String(req.work_type || '').replace(/_/g, ' ')}</TableCell>
                        <TableCell className="text-xs font-mono">{req.hours_worked || '—'}</TableCell>
                        <TableCell className="text-xs font-bold">{req.credit_days}d (Used: {req.used_days || 0}d)</TableCell>
                        <TableCell className="text-xs font-mono text-muted-foreground">{req.expires_at || '—'}</TableCell>
                        <TableCell>
                          <Badge variant="outline" className={`text-[11px] font-bold uppercase ${
                            req.status === 'approved' ? 'text-emerald-500 border-emerald-500/30' :
                            req.status === 'rejected' ? 'text-rose-500 border-rose-500/30' :
                            'text-amber-500 border-amber-500/30'
                          }`}>{req.status}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">{req.review_remarks || req.reason}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {/* ── TAB 5C: My Documents ── */}
      {activeTab === 'documents' && employeeProfile?.employee_id && (
        <HrmsDocumentsSection
          callRpc={callRpc}
          isHR={false}
          selfEmployeeId={employeeProfile.employee_id}
          showToast={triggerToast}
        />
      )}

      {/* ── TAB 5D: My Payslips ── */}
      {activeTab === 'payslips' && (
        <Card className="bg-card border-border shadow-xs">
          <CardHeader className="border-b border-border py-3.5 px-6 flex flex-row items-center justify-between">
            <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
              <IndianRupee className="w-4 h-4 text-amber-500" />
              My Monthly Payslips
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead className="text-right">Payable Days</TableHead>
                  <TableHead className="text-right">Gross Earnings</TableHead>
                  <TableHead className="text-right">Total Deductions</TableHead>
                  <TableHead className="text-right">Net Salary</TableHead>
                  <TableHead className="text-right">Payslip PDF</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {myPayslips.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-10 text-xs text-muted-foreground">
                      No published payslips available for your profile yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  myPayslips.map(slip => (
                    <TableRow key={slip.id}>
                      <TableCell className="text-xs font-semibold">
                        {new Date(slip.year, slip.month - 1).toLocaleString('default', { month: 'long' })} {slip.year}
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono">{slip.payable_days} / {slip.calendar_days}</TableCell>
                      <TableCell className="text-xs text-right font-mono">₹{Number(slip.gross_earnings || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-mono text-rose-500">₹{Number(slip.total_deductions || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-xs text-right font-bold text-emerald-500">₹{Number(slip.net_salary || 0).toLocaleString('en-IN')}</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => generatePayslipPdf(slip, companySettings)}
                          className="h-7 text-xs gap-1"
                        >
                          <Download className="w-3.5 h-3.5" /> Download PDF
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* ── TAB 5E: Team Approvals (Reporting Manager) ── */}
      {activeTab === 'team_approvals' && (
        <div className="space-y-6">
          <Card className="bg-card border-border shadow-xs">
            <CardHeader className="border-b border-border py-3.5 px-6">
              <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider">
                Pending Team Leave Approvals ({teamApprovals.leaves.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Employee</TableHead>
                    <TableHead>Leave Type</TableHead>
                    <TableHead>Dates</TableHead>
                    <TableHead>Days</TableHead>
                    <TableHead>Applied On</TableHead>
                    <TableHead className="text-right">Decision</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {teamApprovals.leaves.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-6 text-xs text-muted-foreground">No pending team leave requests.</TableCell></TableRow>
                  ) : (
                    teamApprovals.leaves.map(lv => (
                      <TableRow key={lv.id}>
                        <TableCell className="text-xs font-bold">{lv.employee_name} <span className="font-mono text-muted-foreground">({lv.employee_id})</span></TableCell>
                        <TableCell className="text-xs">{lv.leave_type_name || lv.leave_type_code}</TableCell>
                        <TableCell className="text-xs font-mono">{lv.start_date} to {lv.end_date}</TableCell>
                        <TableCell className="text-xs font-bold">{lv.total_days}d</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{lv.applied_at ? new Date(lv.applied_at).toLocaleDateString('en-IN') : '—'}</TableCell>
                        <TableCell className="text-right space-x-1.5">
                          <Button
                            size="sm"
                            disabled={teamReviewBusyKey === `leave-${lv.id}`}
                            onClick={async () => {
                              setTeamReviewBusyKey(`leave-${lv.id}`);
                              try {
                                const res = await callRpc('reviewLeaveRequest', { request_id: lv.id, action: 'approve', remarks: 'Approved by Manager' });
                                setSuccessToast(res?.status === 'pending_l2' ? 'Approved Level 1 — escalated to HR.' : 'Leave approved');
                                await loadAttendanceData();
                                if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:approvals-updated'));
                              } catch (err) {
                                triggerToast(err.message || 'Leave approval failed', 'error');
                              } finally {
                                setTeamReviewBusyKey('');
                              }
                            }}
                            className="h-7 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            {teamReviewBusyKey === `leave-${lv.id}` ? '...' : 'Approve'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={teamReviewBusyKey === `leave-${lv.id}`}
                            onClick={async () => {
                              const remarks = window.prompt('Rejection reason (optional):');
                              if (remarks === null) return;
                              setTeamReviewBusyKey(`leave-${lv.id}`);
                              try {
                                await callRpc('reviewLeaveRequest', { request_id: lv.id, action: 'reject', remarks });
                                setSuccessToast('Leave rejected');
                                await loadAttendanceData();
                                if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:approvals-updated'));
                              } catch (err) {
                                triggerToast(err.message || 'Leave rejection failed', 'error');
                              } finally {
                                setTeamReviewBusyKey('');
                              }
                            }}
                            className="h-7 px-2 text-xs text-rose-500 border-rose-500/30"
                          >
                            Reject
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          {teamApprovals.compOffs.length > 0 && (
            <Card className="bg-card border-border shadow-xs">
              <CardHeader className="border-b border-border py-3.5 px-6">
                <CardTitle className="text-xs font-bold text-foreground uppercase tracking-wider">
                  Pending Team Comp-Off Requests ({teamApprovals.compOffs.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Employee</TableHead>
                      <TableHead>Worked Date</TableHead>
                      <TableHead>Credit</TableHead>
                      <TableHead>Reason</TableHead>
                      <TableHead className="text-right">Decision</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {teamApprovals.compOffs.map(c => (
                      <TableRow key={c.id}>
                        <TableCell className="text-xs font-bold">{c.employee_name} ({c.employee_id})</TableCell>
                        <TableCell className="text-xs font-mono">{c.worked_date}</TableCell>
                        <TableCell className="text-xs font-bold">{c.credit_days}d</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{c.reason}</TableCell>
                        <TableCell className="text-right space-x-1.5">
                          <Button
                            size="sm"
                            disabled={teamReviewBusyKey === `compoff-${c.id}`}
                            onClick={async () => {
                              setTeamReviewBusyKey(`compoff-${c.id}`);
                              try {
                                await callRpc('reviewCompOffRequest', { request_id: c.id, action: 'approve' });
                                setSuccessToast('Comp-Off approved');
                                await loadAttendanceData();
                                if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:approvals-updated'));
                              } catch (err) {
                                triggerToast(err.message || 'Comp-Off approval failed', 'error');
                              } finally {
                                setTeamReviewBusyKey('');
                              }
                            }}
                            className="h-7 px-2 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            {teamReviewBusyKey === `compoff-${c.id}` ? '...' : 'Approve'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={teamReviewBusyKey === `compoff-${c.id}`}
                            onClick={async () => {
                              const remarks = window.prompt('Rejection reason (optional):');
                              if (remarks === null) return;
                              setTeamReviewBusyKey(`compoff-${c.id}`);
                              try {
                                await callRpc('reviewCompOffRequest', { request_id: c.id, action: 'reject', remarks });
                                setSuccessToast('Comp-Off rejected');
                                await loadAttendanceData();
                                if (typeof window !== 'undefined') window.dispatchEvent(new Event('hrms:approvals-updated'));
                              } catch (err) {
                                triggerToast(err.message || 'Comp-Off rejection failed', 'error');
                              } finally {
                                setTeamReviewBusyKey('');
                              }
                            }}
                            className="h-7 px-2 text-xs text-rose-500 border-rose-500/30"
                          >
                            Reject
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ── TAB 6: Notices & Policies ── */}
      {activeTab === 'announcements' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {announcements.length === 0 ? (
              <div className="col-span-full text-center py-12 text-muted-foreground text-xs">
                No active company notices or HR policy bulletins at this time.
              </div>
            ) : (
              announcements.map(ann => (
                <Card key={ann.id} className="bg-card border-border shadow-xs">
                  <CardHeader className="p-4 border-b border-border flex items-center justify-between">
                    <span className="text-xs font-bold text-foreground flex items-center gap-2">
                      <Bell className="w-4 h-4 text-primary" />
                      {ann.title}
                    </span>
                    <Badge variant="outline" className="text-[11px] font-semibold uppercase">
                      {ann.category}
                    </Badge>
                  </CardHeader>
                  <CardContent className="p-4 text-xs space-y-2">
                    <p className="text-foreground whitespace-pre-wrap">{ann.content}</p>
                    <div className="pt-2 border-t border-border text-[11px] text-muted-foreground">
                      Published: {new Date(ann.created_at).toLocaleDateString()}
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </div>
      )}

      {/* ── TAB 7: Tax Declarations & Form 16 ── */}
      {activeTab === 'tax' && employeeProfile?.employee_id && (
        <EmployeeTaxDeclarationSection
          callRpc={callRpc}
          showToast={triggerToast}
          companyDetails={companySettings}
          selfEmployeeId={employeeProfile.employee_id}
        />
      )}

      {/* ── TAB 8: Expenses & Salary Advances ── */}
      {activeTab === 'expenses_loans' && (
        employeeProfile?.employee_id ? (
          <HrmsExpensesLoansSection
            projects={projectList}
            callRpc={callRpc}
            isHR={false}
            canAccessPayroll={false}
            selfEmployeeId={employeeProfile.employee_id}
            showToast={triggerToast}
          />
        ) : (
          <Card className="bg-card border-border">
            <CardContent className="p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-foreground">Employee Profile Not Linked</p>
              <p className="text-xs text-muted-foreground">
                Your login (<span className="font-mono">{user?.email}</span>) is not yet linked to an employee record in HRMS. Please contact HR to link your work email so you can submit expense claims and salary advances.
              </p>
            </CardContent>
          </Card>
        )
      )}

      {/* ── TAB 9: Goals & Appraisals ── */}
      {activeTab === 'pms' && employeeProfile?.employee_id && (
        <EmployeePmsSection
          callRpc={callRpc}
          showToast={triggerToast}
          selfEmployeeId={employeeProfile.employee_id}
        />
      )}

      {/* ── TAB 10: My Assets ── */}
      {activeTab === 'assets' && employeeProfile?.employee_id && (
        <HrmsAssetsSection
          callRpc={callRpc}
          isHR={false}
          selfEmployeeId={employeeProfile.employee_id}
          showToast={triggerToast}
        />
      )}

      {/* ── TAB 11: My Official HR Letters ── */}
      {activeTab === 'letters' && employeeProfile?.employee_id && (
        <HrmsLettersSection
          callRpc={callRpc}
          isHR={false}
          selfEmployeeId={employeeProfile.employee_id}
          companyDetails={companySettings}
          showToast={triggerToast}
        />
      )}

      {/* ── TAB 12: HR Helpdesk ── */}
      {activeTab === 'helpdesk' && employeeProfile?.employee_id && (
        <HrmsHelpdeskSection
          callRpc={callRpc}
          isHR={false}
          selfEmployeeId={employeeProfile.employee_id}
          showToast={triggerToast}
        />
      )}

      {/* ── TAB 13: Organization Chart ── */}
      {activeTab === 'org_chart' && (
        <HrmsOrgChartSection callRpc={callRpc} />
      )}

      {/* ── Modal: Request Comp-Off Credit ── */}
      {compOffModalOpen && (
        <Dialog
          open={compOffModalOpen}
          onClose={() => setCompOffModalOpen(false)}
          title="Request Compensatory Off Credit"
          maxWidth="max-w-md"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmittingCompOff(true);
              try {
                await callRpc('applyCompOffCredit', {
                  ...compOffForm,
                  employee_id: employeeProfile?.employee_id
                });
                setCompOffModalOpen(false);
                setSuccessToast('Comp-Off credit request submitted for manager/HR approval.');
                await loadAttendanceData();
              } catch (err) {
                triggerToast(err.message || 'Failed to submit Comp-Off request', 'error');
              } finally {
                setSubmittingCompOff(false);
              }
            }}
            className="space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-semibold text-foreground">Date Worked *</label>
                <Input
                  type="date"
                  required
                  value={compOffForm.worked_date}
                  onChange={(e) => setCompOffForm({ ...compOffForm, worked_date: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-foreground">Work Type</label>
                <Select
                  value={compOffForm.work_type}
                  onChange={(e) => setCompOffForm({ ...compOffForm, work_type: e.target.value })}
                  className="mt-1 h-8 text-xs"
                >
                  <option value="holiday">Company Holiday</option>
                  <option value="weekly_off">Weekly Off</option>
                  <option value="extra_hours">Extra Working Day / Overtime</option>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-semibold text-foreground">Hours Worked</label>
                <Input
                  type="number"
                  step="0.5"
                  required
                  value={compOffForm.hours_worked}
                  onChange={(e) => setCompOffForm({ ...compOffForm, hours_worked: Number(e.target.value) })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-foreground">Credit Claimed (Days)</label>
                <Select
                  value={compOffForm.credit_days}
                  onChange={(e) => setCompOffForm({ ...compOffForm, credit_days: Number(e.target.value) })}
                  className="mt-1 h-8 text-xs"
                >
                  <option value={1}>1.0 Day (Full Day)</option>
                  <option value={0.5}>0.5 Day (Half Day)</option>
                </Select>
              </div>
            </div>
            <div>
              <label className="font-semibold text-foreground">Reason / Task Summary *</label>
              <Textarea
                required
                rows={3}
                value={compOffForm.reason}
                onChange={(e) => setCompOffForm({ ...compOffForm, reason: e.target.value })}
                placeholder="Describe work completed on holiday or weekly off..."
                className="mt-1 text-xs"
              />
            </div>
            <div className="pt-2 border-t border-border flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setCompOffModalOpen(false)}>Cancel</Button>
              <Button type="submit" size="sm" disabled={submittingCompOff}>
                {submittingCompOff ? 'Submitting...' : 'Submit Comp-Off Request'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}

      {/* ── Modal: Apply Leave ── */}
      {applyLeaveModalOpen && (
        <Dialog
          open={applyLeaveModalOpen}
          onClose={() => setApplyLeaveModalOpen(false)}
          title="Apply for Leave"
          maxWidth="max-w-md"
        >
          <form onSubmit={handleApplyLeaveSubmit} className="space-y-3 text-xs">
            <div>
              <label className="font-semibold text-foreground">Leave Type</label>
              <Select
                value={applyLeaveForm.leave_type_code}
                onChange={(e) => setApplyLeaveForm({ ...applyLeaveForm, leave_type_code: e.target.value })}
                className="mt-1 h-8 text-xs"
              >
                {leaveTypes.map(t => (
                  <option key={t.code} value={t.code}>
                    {t.name} ({t.code})
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="font-semibold text-foreground">Start Date</label>
                <Input
                  type="date"
                  required
                  value={applyLeaveForm.start_date}
                  onChange={(e) => setApplyLeaveForm({ ...applyLeaveForm, start_date: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
              <div>
                <label className="font-semibold text-foreground">End Date</label>
                <Input
                  type="date"
                  required
                  value={applyLeaveForm.end_date}
                  onChange={(e) => setApplyLeaveForm({ ...applyLeaveForm, end_date: e.target.value })}
                  className="mt-1 h-8 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="checkbox"
                id="isHalfDay"
                checked={applyLeaveForm.is_half_day}
                onChange={(e) => setApplyLeaveForm({ ...applyLeaveForm, is_half_day: e.target.checked })}
              />
              <label htmlFor="isHalfDay" className="font-medium text-foreground">Apply for Half Day</label>
            </div>

            <div>
              <label className="font-semibold text-foreground">Reason *</label>
              <Textarea
                required
                placeholder="State reason for absence..."
                value={applyLeaveForm.reason}
                onChange={(e) => setApplyLeaveForm({ ...applyLeaveForm, reason: e.target.value })}
                className="mt-1 text-xs"
              />
            </div>

            <div className="pt-2 border-t border-border flex items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setApplyLeaveModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={applyingLeave}>
                {applyingLeave ? 'Submitting...' : 'Submit Leave Application'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      <Dialog
        open={punchModalOpen}
        onClose={handleClosePunchModal}
        title={`Live Site Punch ${punchType === 'in' ? 'In (Start Shift)' : 'Out (End Shift)'}`}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          {/* Target Project Display */}
          <div className="p-3 bg-muted/40 rounded-lg border border-border flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Allocated Site:</span>
            <span className="font-bold text-foreground flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-amber-500" />
              {activeProject || 'General Project'}
            </span>
          </div>

          {/* Camera Capture Area */}
          <div className="relative aspect-4/3 bg-black rounded-2xl overflow-hidden border border-border flex items-center justify-center">
            {selfiePreview ? (
              <img src={selfiePreview} alt="Captured Selfie" className="w-full h-full object-cover" />
            ) : (
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                className="w-full h-full object-cover transform -scale-x-100"
              />
            )}

            {/* Selfie Overlay Framing Guide */}
            {!selfiePreview && cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                <div className="w-48 h-56 border-2 border-dashed border-amber-500/60 rounded-full" />
              </div>
            )}

            {/* Camera error banner */}
            {cameraError && (
              <div className="absolute inset-x-4 bottom-4 p-3 bg-red-950/90 border border-red-500/50 rounded-lg text-xs text-red-200">
                <AlertTriangle className="w-4 h-4 inline mr-1 text-red-400" />
                {cameraError}
              </div>
            )}
          </div>

          {/* Browser Permission Help Box if Blocked */}
          {(cameraError?.includes('denied') || gpsError?.includes('denied') || cameraError?.includes('permission') || gpsError?.includes('permission')) && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
              <div className="flex items-start gap-2 text-amber-500 font-bold">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Browser Permission Blocked</span>
              </div>
              <div className="text-[11px] text-muted-foreground leading-relaxed space-y-1">
                <div>Your browser has blocked Camera or Location access. To unblock:</div>
                <div className="pl-2 space-y-0.5 text-foreground">
                  <div>1. Click the <strong>🔒 lock or sliders icon</strong> on the left side of your browser URL bar.</div>
                  <div>2. Set both <strong>Camera</strong> and <strong>Location</strong> to <strong>Allow</strong>.</div>
                  <div>3. Tap the button below to re-acquire hardware.</div>
                </div>
              </div>
              <div className="pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setCameraError(null);
                    setGpsError(null);
                    startCamera();
                    fetchGpsLocation();
                  }}
                  className="text-xs border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Retry Camera & GPS Access
                </Button>
              </div>
            </div>
          )}

          {/* Hidden File Input for Native Camera / Photo Upload */}
          <input
            type="file"
            ref={fileInputRef}
            accept="image/*"
            capture="user"
            className="hidden"
            onChange={handleFileCapture}
          />

          {/* Camera Control Buttons */}
          <div className="flex items-center justify-center gap-3 flex-wrap">
            {selfiePreview ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSelfiePreview(null);
                    startCamera();
                  }}
                  className="text-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1 text-amber-500" /> Retake Live
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs"
                >
                  <Upload className="w-3.5 h-3.5 mr-1 text-amber-500" /> Re-upload Photo
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-wrap justify-center">
                <Button
                  size="sm"
                  onClick={captureSelfie}
                  disabled={!cameraActive}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs px-5 cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-4 h-4 mr-1.5" /> Capture Live Snapshot
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs border-amber-500/40 text-amber-500 hover:bg-amber-500/10 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 mr-1.5" /> Take Photo / Upload Selfie
                </Button>
              </div>
            )}
          </div>

          {/* GPS Telemetry Bar */}
          <div className="p-3 bg-muted/30 border border-border rounded-lg space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-muted-foreground flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-amber-500" />
                GPS Coordinates & Precision
              </span>
              <div className="flex items-center gap-2">
                {gpsLoading ? (
                  <span className="text-amber-500 text-[11px] font-mono animate-pulse">Acquiring GPS Fix...</span>
                ) : gpsCoords ? (
                  <span className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md border ${
                    gpsCoords.accuracy <= 30
                      ? 'text-emerald-500 bg-emerald-500/10 border-emerald-500/30'
                      : gpsCoords.accuracy <= 80
                      ? 'text-blue-500 bg-blue-500/10 border-blue-500/30'
                      : 'text-amber-500 bg-amber-500/10 border-amber-500/30'
                  }`}>
                    ±{gpsCoords.accuracy > 1000 ? `${(gpsCoords.accuracy / 1000).toFixed(1)}km` : `${gpsCoords.accuracy}m`}{' '}
                    {gpsCoords.accuracy <= 30
                      ? '🎯 Exact Satellite Lock'
                      : gpsCoords.accuracy <= 80
                      ? '📍 Good Precision'
                      : '📡 Coarse / Approximate'}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={fetchGpsLocation}
                  disabled={gpsLoading}
                  className="text-xs text-amber-500 hover:underline flex items-center gap-1 cursor-pointer font-semibold ml-1"
                >
                  <RotateCcw className={`w-3 h-3 ${gpsLoading ? 'animate-spin' : ''}`} /> Refresh GPS
                </button>
              </div>
            </div>

            {gpsCoords && (
              <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                <div>
                  Lat: <span className="text-foreground font-semibold">{gpsCoords.latitude.toFixed(6)}</span>, Lng: <span className="text-foreground font-semibold">{gpsCoords.longitude.toFixed(6)}</span>
                </div>
                <a
                  href={`https://www.google.com/maps?q=${gpsCoords.latitude},${gpsCoords.longitude}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-amber-500 hover:underline flex items-center gap-1 font-semibold"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> View on Google Maps ↗
                </a>
              </div>
            )}
            {gpsCoords && gpsCoords.accuracy > 80 && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
                <div className="font-bold text-amber-500 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Mobile Location Door Kyu Dikh Rahi Hai? (Accuracy: ±{gpsCoords.accuracy > 1000 ? `${(gpsCoords.accuracy / 1000).toFixed(1)} km` : `${gpsCoords.accuracy}m`})</span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Mobile phone par exact pinpoint location ke liye browser ko <strong>&ldquo;Precise Location&rdquo;</strong> allow karna zaroori hai:
                </p>
                <div className="text-[11px] space-y-1.5 bg-background/60 p-2.5 rounded-lg border border-border">
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-500">1.</span>
                    <span>Chrome ke upar URL bar me <strong>🔒 Lock icon</strong> (ya sliders) dabayein.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-500">2.</span>
                    <span><strong>Permissions → Location</strong> me jakar <strong>&ldquo;Use precise location&rdquo; (सटीक स्थान)</strong> ON karein.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-500">3.</span>
                    <span>Phone Settings → Location me <strong>Google Location Accuracy</strong> ON karein.</span>
                  </div>
                  <div className="flex items-start gap-1.5">
                    <span className="font-bold text-amber-500">4.</span>
                    <span>Agar room ke andar ho to window ke paas aakar <strong>Refresh GPS</strong> dabayein.</span>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={fetchGpsLocation}
                  className="w-full text-xs font-semibold border-amber-500/40 text-amber-500 hover:bg-amber-500/10"
                >
                  <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Re-Scan Exact Satellite GPS
                </Button>
              </div>
            )}
            {gpsAddress && (
              <div className="text-[11px] text-foreground font-medium leading-relaxed bg-card p-2 rounded-lg border border-border/60">
                {gpsAddress}
              </div>
            )}
            {gpsError && (
              <div className="text-[11px] text-rose-500 font-medium">
                {gpsError}
              </div>
            )}
          </div>

          {/* Out of Site Warning Box */}
          {outOfSiteWarning && (
            <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
              <div className="font-bold text-amber-500 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Outside Designated Site Radius</span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {outOfSiteWarning}
              </p>
              <Button
                size="sm"
                onClick={() => handleSubmitPunch(true)}
                disabled={punchSubmitting}
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs"
              >
                Submit as Out-of-Site Attendance (Manager Review)
              </Button>
            </div>
          )}

          {/* Action Footer */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <Button variant="outline" size="sm" onClick={handleClosePunchModal} disabled={punchSubmitting}>
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={() => handleSubmitPunch(false)}
              disabled={punchSubmitting || !selfiePreview || !gpsCoords}
              className={`font-bold text-xs ${
                punchType === 'in' ? 'bg-emerald-600 hover:bg-emerald-500 text-white' : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              {punchSubmitting ? 'Recording Punch...' : `Confirm Punch ${punchType === 'in' ? 'In' : 'Out'}`}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* ── Modal: Regularisation Request ── */}
      <Dialog
        open={regModalOpen}
        onClose={() => setRegModalOpen(false)}
        title="Request Attendance Regularisation / Correction"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSubmitRegularisation} className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Missed a punch due to poor mobile network, site emergency, or battery failure? Submit a correction request with proposed times for your manager to review.
          </p>

          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">Target Date</label>
            <Input
              type="date"
              value={regFormData.date}
              max={getModuleISTDateString()}
              onChange={(e) => setRegFormData({ ...regFormData, date: e.target.value })}
              required
              className="text-xs"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">Project Site</label>
            <Select
              value={regFormData.project || activeProject}
              onChange={(e) => setRegFormData({ ...regFormData, project: e.target.value })}
              className="w-full text-xs"
            >
              {projectList.map(p => (
                <option key={p} value={p}>{p}</option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Proposed In Time</label>
              <Input
                type="time"
                value={regFormData.proposed_punch_in}
                onChange={(e) => setRegFormData({ ...regFormData, proposed_punch_in: e.target.value })}
                className="text-xs"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-muted-foreground mb-1 block">Proposed Out Time</label>
              <Input
                type="time"
                value={regFormData.proposed_punch_out}
                onChange={(e) => setRegFormData({ ...regFormData, proposed_punch_out: e.target.value })}
                className="text-xs"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-muted-foreground mb-1 block">Reason for Regularisation</label>
            <Textarea
              rows={3}
              value={regFormData.reason}
              onChange={(e) => setRegFormData({ ...regFormData, reason: e.target.value })}
              placeholder="e.g. Phone battery drained on site; was present with site supervisor from 9:30 AM to 6:30 PM."
              required
              className="text-xs"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <Button variant="outline" size="sm" type="button" onClick={() => setRegModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" type="submit" disabled={submittingReg} className="text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950">
              {submittingReg ? 'Submitting...' : 'Submit Request'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* ── Modal: Selfie Preview ── */}
      <Dialog
        open={!!viewSelfieModal}
        onClose={() => setViewSelfieModal(null)}
        title={viewSelfieModal?.title || 'Attendance Selfie Photograph'}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          <div className="aspect-4/3 rounded-2xl overflow-hidden bg-black flex items-center justify-center border border-border">
            {viewSelfieModal?.src && (
              <img src={viewSelfieModal.src} alt="Selfie" className="w-full h-full object-contain" />
            )}
          </div>
          <div className="flex justify-end">
            <Button variant="outline" size="sm" onClick={() => setViewSelfieModal(null)}>
              Close
            </Button>
          </div>
        </div>
      </Dialog>

      {/* ── Modal: GPS Location Map ── */}
      <Dialog
        open={!!viewMapModal}
        onClose={() => setViewMapModal(null)}
        title={viewMapModal?.title || 'GPS Verification Map'}
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          {viewMapModal && (() => {
            const numLat = Number(viewMapModal.lat) || 0;
            const numLng = Number(viewMapModal.lng) || 0;
            const minLng = (numLng - 0.005).toFixed(6);
            const minLat = (numLat - 0.005).toFixed(6);
            const maxLng = (numLng + 0.005).toFixed(6);
            const maxLat = (numLat + 0.005).toFixed(6);
            return (
              <>
                <div className="h-72 rounded-2xl overflow-hidden border border-border bg-muted">
                  <iframe
                    title="Location Map"
                    width="100%"
                    height="100%"
                    frameBorder="0"
                    src={`https://www.openstreetmap.org/export/embed.html?bbox=${minLng},${minLat},${maxLng},${maxLat}&layer=mapnik&marker=${numLat.toFixed(6)},${numLng.toFixed(6)}`}
                  />
                </div>
                <div className="p-3 bg-muted/40 rounded-lg border border-border text-xs space-y-1">
                  <div className="font-semibold text-foreground">{viewMapModal.address}</div>
                  <div className="text-muted-foreground font-mono text-[11px]">
                    Coordinates: {numLat.toFixed(6)}, {numLng.toFixed(6)}
                  </div>
                </div>
                <div className="flex items-center justify-between pt-2">
                  <a
                    href={`https://www.google.com/maps/search/?api=1&query=${numLat},${numLng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-amber-500 hover:underline flex items-center gap-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Open in Google Maps
                  </a>
                  <Button variant="outline" size="sm" onClick={() => setViewMapModal(null)}>
                    Close
                  </Button>
                </div>
              </>
            );
          })()}
        </div>
      </Dialog>
    </div>
  );
}
