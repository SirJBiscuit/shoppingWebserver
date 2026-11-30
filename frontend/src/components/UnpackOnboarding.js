import { useState, useEffect } from 'react';
import { Sparkles, Package, RefreshCw, CheckCircle, Home, RotateCcw, PartyPopper } from 'lucide-react';
import SpotlightTour from './SpotlightTour';

// One-time guided tour for Unpack — the last leg of the trip pipeline
// (shopping list → Unpack → Home Inventory). Fires automatically once
// per user (flag lives in StagingArea) and is replayable from the ?
// button in the page header. Everything it points at lives on this page,
// so no drive hook — the retry loop inside SpotlightTour waits for
// late-mounted targets (skipped tray, trip banner).
const STEPS = [
  {
    icon: Sparkles,
    title: 'Welcome to Unpack',
    description: 'Where trips come home',
    tint: 'from-emerald-500 to-green-600',
    focusElement: null,
    instructions: [
      'When you complete a shopping trip, checked-off items land here',
      'Put them away and they become your Home Inventory — quantities, locations and expiry tracking all update',
    ],
  },
  {
    icon: Package,
    title: 'Staged Items',
    description: 'Sorted by where they live',
    tint: 'from-blue-500 to-indigo-600',
    focusElement: '[data-staging-tour="items"]',
    instructions: [
      'Items are auto-sorted into Fridge, Freezer and Pantry groups',
      'Tap any card to see it up close and put it away — or tap Put Away right on the card',
    ],
  },
  {
    icon: RefreshCw,
    title: 'Smart Rotation',
    description: 'No more stale stock',
    tint: 'from-amber-500 to-orange-600',
    focusElement: '[data-staging-tour="rotation"]',
    instructions: [
      'Selecting an item checks it against what you already own',
      'Suggestions tell you to use old stock first, merge duplicates, or toss something expired',
      'Resolve a suggestion and it remembers your call for next time',
    ],
  },
  {
    icon: CheckCircle,
    title: 'Put Away',
    description: 'One at a time — or all at once',
    tint: 'from-green-500 to-emerald-600',
    focusElement: '[data-staging-tour="put-away-all"]',
    instructions: [
      'Put Away on a card files just that item into Home Inventory',
      'Put Away All empties the tray in one tap when everything looks right',
    ],
  },
  {
    icon: Home,
    title: 'Current Pantry',
    description: 'What you already own',
    tint: 'from-teal-500 to-cyan-600',
    focusElement: '[data-staging-tour="pantry"]',
    instructions: [
      'This column previews your Home Inventory while you decide',
      'Useful for spotting duplicates before you file the new stock',
    ],
  },
  {
    icon: RotateCcw,
    title: "Didn't Buy Tray",
    description: 'Skipped items recover here',
    tint: 'from-amber-500 to-yellow-600',
    focusElement: '[data-staging-tour="skipped"]',
    instructions: [
      'Items you left unchecked aren\'t lost — they wait in the amber tray after a trip',
      'Tap + on any chip to drop it back onto your new list',
    ],
  },
  {
    icon: PartyPopper,
    title: 'All Put Away!',
    description: 'Trip complete',
    tint: 'from-violet-500 to-fuchsia-600',
    focusElement: null,
    instructions: [
      'Empty the tray and the celebration card links straight into Home Inventory',
      'Replay this tour anytime from the ? button in the Unpack header',
    ],
  },
];

const UnpackOnboarding = ({ open, onClose }) => {
  const [step, setStep] = useState(0);

  useEffect(() => { if (open) setStep(0); }, [open]);

  if (!open) return null;
  const close = () => { setStep(0); onClose(); };

  return (
    <SpotlightTour
      steps={STEPS}
      step={step}
      onStepChange={setStep}
      onFinish={close}
      onSkip={close}
    />
  );
};

export const unpackOnboardingKey = (userId) => `unpack_onboarding_v1_${userId || 'guest'}`;

export default UnpackOnboarding;
