// api.js — Barrel re-exporter
// All domain functions are split into app/lib/api/<domain>.js
// This file provides a unified import surface for backward compatibility.

export { logAudit, getDefaultPOGeneralTerms, setDefaultPOGeneralTerms } from './api/core.js';
export { loginUser, getMySession, inviteUserAdmin, sendInvite, listUsersAdmin, listActiveUsers, deleteUserAdmin, setUserActiveAdmin, setUserRolesAdmin, setUserPermissionsAdmin, resetUserPasswordAdmin, addCustomRole, logoutUser as logoutVendor, logoutUser, acceptInvite } from './api/auth.js';
export { getBootData, getBootBundle, clearCacheAndGetMaster, getDashboardKPIs, getMasterData, getFinancialDiagnostics, getSystemPaymentsDetail, deduplicateSystemPayments, getMasterHealth, getVendorsOnly, getPOsOnly, getPaymentsOnly } from './api/dashboard.js';
export { getProjectDetails, updateProjectFinancials, getProjectFinancialSummary, mergeProjects } from './api/projects.js';
export { addVendor, updateVendor, getVendorByName, getVendorSummary, deleteVendor, checkVendorDuplicate } from './api/vendors.js';
export { listPOsJson, getPOsByVendor, savePO, updatePOFull, shortClosePO, deletePOFull, submitPOForApproval, approvePO, addPOComment, getPOApprovalHistory, addManualPayment, getPOPayments, getPOPrefix, getNextPONumber, setPOPrefix, sendPOToVendor, getPOFullDetails, getPOItems, correctLegacyPOPaidAmount } from './api/purchase-orders.js';
export { listPaymentRequests, getApprovalQueue, getRemittanceQueue, getCommandCenter, sendPaymentAdvice, createPaymentRequest, updatePaymentRequest, bulkApprovePayments, bulkRejectPayments, bulkRemitPayments, remitPaymentRequest, approvePaymentWithChain, transitionPaymentWorkflow, setPaymentHold, getApprovalHistory, reconcileRemittedPaymentsToPOLedger, deleteRemittedPayment, deletePaymentRequest, addPaymentComment } from './api/payments.js';
export { getFeaturePermissions, setFeaturePermissions, clearAllCaches, getCompanySettings, setCompanySettings, getDefaultCCRecipients, setDefaultCCRecipients, getControlPolicies, setControlPolicies } from './api/settings.js';
export { getAuditLogs, listAuditLog, getPaymentReportRows, getTDSRegisterReport, getVendorTDSReport, getProjectTDSReport, getApprovalAuditReport, getDayWiseApprovalReport, updateForm16AStatus, getTDSChallans281, saveTDSChallan281 } from './api/reports.js';
export { uploadScopedAttachment as uploadAttachment, getAttachments, deleteAttachment } from './api/attachments.js';
export { updateUserDetailsAdmin } from './api/auth.js';
export { getApprovalWorkflows, getApprovalWorkflow, createApprovalWorkflow, updateApprovalWorkflow, deleteApprovalWorkflow, cloneApprovalWorkflow, activateApprovalWorkflow, deactivateApprovalWorkflow, reorderWorkflowStages } from './api/workflow.js';
export { getNumberSeriesConfig, getAllNumberSeriesConfigs, updateNumberSeriesConfig, previewNumberSeries, getNextSeriesNumber } from './api/number-series.js';
export { getTDSSections, getAllTDSSections, createTDSSection, updateTDSSection, deleteTDSSection, setDefaultTDS, toggleTDSStatus, getDefaultTDSConfig, setDefaultTDSConfig } from './api/tds.js';
export { submitDPR, listDPRs, getDPR, updateDPR, deleteDPR, listTemplates, createTemplate, updateTemplate, deleteTemplate, getDPRSettings, saveDPRSettings } from './api/dpr.js';
export { listSchedules, saveSchedule, getWPRAggregation, createWPRReport, listWPRReports, getWPRReport, deleteWPRReport } from './api/wpr.js';
export { acquireDocumentLock, releaseDocumentLock, getActiveLocks } from './api/locks.js';
export { registerPresence, deregisterPresence, getActivePresence } from './api/presence.js';
export { addComment, getComments, requestPaymentClarification, answerPaymentClarification, getActivityStream, createTask, allocateTask, getUserTasks, updateTaskStatus } from './api/collaboration.js';
export { getUserNotifications, getUnreadCount, markNotificationRead, markAllNotificationsRead } from './api/notifications.js';
export { vendorLogin, getVendorPortalSession, getVendorPortalPOs, getVendorPortalPO, submitVendorInvoice, getVendorPortalInvoices, getVendorPortalInvoice, listInvoices, getInvoice, uploadInternalInvoice, updateInvoiceStatus, getPOInvoices, inviteVendorPortalUserAdmin, createVendorInvitation, resendVendorInvitation, getVendorOnboardingByToken, submitVendorOnboarding, listPendingOnboardings, getOnboardingDetails, approveVendorOnboarding, rejectVendorOnboarding, toggleVendorPortalAccess, deleteInvoice, updateInvoice, toggleInvoicePosted, bulkToggleInvoicePosted, listActiveInvitations } from './api/invoices.js';
export { sendInternalWhatsApp, whatsappPO, whatsappPaymentAdvice } from './api/whatsappService.js';
export { createDatabaseBackup, getSystemHealthAndDiagnostics, getGoogleDriveConfig, saveGoogleDriveConfig, testGoogleDriveConnection, performAutoBackupToGoogleDrive, restoreDatabaseTableChunk } from './api/system.js';



export { createCreditNote, listCreditNotes, deleteCreditNote } from './api/credit-notes.js';
export { listGRNs, getGRNDetail, getPOItemsForGRN, listPOOptionsForGRN, submitGRN, updateGRN, reviewGRN, convertGRNToInvoice } from './api/grn.js';

export {
  initSiteAttendanceTables,
  listSiteEmployees,
  getSiteEmployee,
  createOrUpdateSiteEmployee,
  allocateEmployeeToProject,
  transferEmployeeProject,
  getSiteGeofence,
  saveSiteGeofence,
  punchAttendance,
  getMyAttendanceToday,
  getMyAttendanceHistory,
  getManagementAttendanceKPIs,
  getDailyAttendanceRegister,
  getProjectWorkforceSummary,
  submitAttendanceRegularisation,
  listAttendanceRegularisations,
  reviewAttendanceRegularisation,
  getAttendanceAuditLogs,
  reverseGeocodeLocation
} from './api/attendance.js';

export {
  initHrmsTables,
  getHrmsDashboardKPIs,
  listHrmsEmployees,
  getHrmsEmployee,
  saveHrmsEmployee,
  deleteHrmsEmployee,
  updateEmployeeLifecycle,
  getLeaveTypes,
  saveLeaveType,
  getEmployeeLeaveBalances,
  applyLeave,
  listLeaveRequests,
  reviewLeaveRequest,
  cancelLeaveRequest,
  getHrmsShifts,
  saveHrmsShift,
  deleteHrmsShift,
  getHrmsHolidays,
  saveHrmsHoliday,
  deleteHrmsHoliday,
  getPendingApprovalsSummary,
  listEmployeeDocuments,
  uploadEmployeeDocument,
  verifyEmployeeDocument,
  deleteEmployeeDocument,
  getHrmsAnnouncements,
  saveHrmsAnnouncement,
  deleteHrmsAnnouncement,
  getHrmsSettings,
  saveHrmsSettings,
  getMonthlyPayrollAttendance,
  lockMonthlyAttendance,
  getOnboardingChecklist,
  updateOnboardingTask,
  getCompOffSummary,
  applyCompOffCredit,
  listCompOffRequests,
  reviewCompOffRequest,
  runHrmsAutomatedReminders,
  getHrmsNotificationLogs,
  listSalaryStructures,
  saveSalaryStructure,
  generateMonthlyPayslips,
  listPayslips,
  updatePayslip,
  getEmployeeSelfDashboard,
  getAbsentEmployeesReport
} from './api/hrms.js';

export {
  getTaxDeclaration,
  listTaxDeclarations,
  saveTaxDeclaration,
  reviewTaxDeclaration,
  exportPfEcrData,
  calculateFnfSettlement,
  listFnfSettlements,
  saveFnfSettlement,
  runLeaveAccrual,
  getLeaveAccrualLogs,
  getApprovalChains,
  saveApprovalChain,
  listAppraisalCycles,
  saveAppraisalCycle,
  listGoals,
  saveGoal,
  listAppraisals,
  submitAppraisalReview,
  applyAppraisalIncrement,
  listExpenseClaims,
  submitExpenseClaim,
  submitExpenseReport,
  listExpenseReports,
  updateExpenseClaim,
  reviewExpenseClaim,
  bulkReviewExpenseClaims,
  deleteExpenseClaim,
  getExpenseClaimTimeline,
  listExpenseCategories,
  saveExpenseCategory,
  exportExpenseRegister,
  listLoansAdvances,
  applyLoanAdvance,
  reviewLoanAdvance,
  listHrmsAssets,
  saveHrmsAsset,
  listHelpdeskTickets,
  createHelpdeskTicket,
  updateHelpdeskTicket,
  listGeneratedLetters,
  recordGeneratedLetter,
  getOrgChartData
} from './api/hrms-enterprise.js';

export {
  initBoqTables,
  getItemMasterList,
  getItemMasterItem,
  saveItemMaster,
  deleteItemMaster,
  importItemMasterBulk,
  createBoq,
  getBoqList,
  getBoqVersionsList,
  getBoqVersion,
  saveBoqSection,
  deleteBoqSection,
  saveBoqItem,
  deleteBoqItem,
  reorderBoqItems,
  saveBomComponents,
  getBomComponents,
  submitBoqForApproval,
  approveBoqVersion,
  rejectBoqVersion,
  createBoqRevision,
  createPoFromBoq,
  getBoqItemsForPoImport,
  linkPoItemToBoq,
  cancelBoqPoLink,
  getBoqProcurementStatus,
  getBoqDashboard,
  exportBoqToExcel,
  importBoqFromCsv,
  importBoqFromExcel,
  autoMatchBoqWithMaster,
  getBoqCategoryHierarchy,
  searchMasterItems,
  createMasterItemAndAddToBoq,
  updateBoqItemRate
} from './api/boq.js';

export {
  initEnterpriseUpgradeSchemas
} from './api/schema-upgrade.js';

export {
  listClients,
  getClient,
  saveClient,
  deleteClient,
  getClientProjectsAndBoqs
} from './api/clients.js';

export {
  listRateContracts,
  getRateContract,
  saveRateContract,
  approveRateContract,
  getEligibleRateContractsForPO
} from './api/rate-contracts.js';

export {
  generateMasterRateExcel,
  parseAndValidateMasterRateExcel,
  confirmMasterRateImport
} from './api/excel-master-rates.js';

export {
  getProjectSchedule,
  listProjectScheduleTasks,
  saveScheduleTask,
  deleteScheduleTask,
  updateTaskProgressFromDpr,
  importBoqItemsToSchedule
} from './api/schedule.js';

export {
  getEmployeeTaskDashboard,
  getProjectManagerTaskDashboard,
  getManagementTaskDashboard
} from './api/task-dashboard.js';

export {
  listPayrollAdjustments,
  savePayrollAdjustment,
  deletePayrollAdjustment,
  listHrmsDepartments,
  saveHrmsDepartment
} from './api/hrms.js';


