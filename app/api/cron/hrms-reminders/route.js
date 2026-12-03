import { NextResponse } from 'next/server';
import { executeHrmsReminders } from '../../../lib/api/hrms.js';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function handleCronReminders(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return NextResponse.json({ error: 'HRMS reminders schedule is unconfigured' }, { status: 503 });
  if (request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await executeHrmsReminders({
      types: ['punch_in', 'punch_out', 'birthday'],
      dryRun: false,
      triggerSource: 'cron'
    });
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      result
    });
  } catch (error) {
    console.error('HRMS Automated Reminders Cron Failed:', error);
    return NextResponse.json({ success: false, error: error.message || 'Reminders failed' }, { status: 500 });
  }
}

export async function GET(request) {
  return handleCronReminders(request);
}

export async function POST(request) {
  return handleCronReminders(request);
}
