import type { TimeOfDayMode, TimeOfDaySlot } from '../types';

export interface TimeOfDayInfo {
  id: TimeOfDaySlot;
  label: string;
  windowLabel: string;
  vibeCaption: string;
}

export const TIME_OF_DAY_SLOTS: TimeOfDayInfo[] = [
  {
    id: 'morning',
    label: 'Morning',
    windowLabel: '5 AM – 12 PM',
    vibeCaption: 'Fresh acoustic, soulful & uplifting morning songs',
  },
  {
    id: 'noon',
    label: 'Noon',
    windowLabel: '12 PM – 3 PM',
    vibeCaption: 'Upbeat midday energy & feel-good chart hits',
  },
  {
    id: 'afternoon',
    label: 'Afternoon',
    windowLabel: '3 PM – 6 PM',
    vibeCaption: 'Breezy indie, lo-fi & mellow afternoon grooves',
  },
  {
    id: 'evening',
    label: 'Evening',
    windowLabel: '6 PM – 9 PM',
    vibeCaption: 'Golden-hour romantic, chai-time & sunset drive songs',
  },
  {
    id: 'night',
    label: 'Night',
    windowLabel: '9 PM – 12 AM',
    vibeCaption: 'Deep romantic slow jams & soothing night classics',
  },
  {
    id: 'late_night',
    label: 'Late Night',
    windowLabel: '12 AM – 5 AM',
    vibeCaption: 'Quiet midnight lo-fi, acoustic & reflective ballads',
  },
];

export const TIME_OF_DAY_MAP: Record<TimeOfDaySlot, TimeOfDayInfo> = TIME_OF_DAY_SLOTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TimeOfDaySlot, TimeOfDayInfo>
);

export function getTimeOfDaySlot(date: Date = new Date()): TimeOfDaySlot {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 15) return 'noon';
  if (hour >= 15 && hour < 18) return 'afternoon';
  if (hour >= 18 && hour < 21) return 'evening';
  if (hour >= 21 && hour <= 23) return 'night';
  return 'late_night';
}

export function resolveActiveTimeOfDay(mode: TimeOfDayMode, date: Date = new Date()): TimeOfDaySlot {
  if (mode === 'auto') {
    return getTimeOfDaySlot(date);
  }
  return mode;
}
