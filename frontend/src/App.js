import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { CartAnimationProvider } from './contexts/CartAnimationContext';
import { FeatureFlagProvider } from './context/FeatureFlagContext';
import { OptimizationProvider } from './contexts/OptimizationContext';
import { PreviewModeProvider } from './contexts/PreviewModeContext';
import { EditorProvider } from './contexts/EditorContext';
import { OverlayInteractionProvider } from './overlay/OverlayInteractions';
import FlyingItemAnimation from './components/FlyingItemAnimation';
// import MobileBottomNav from './components/MobileBottomNav'; // Disabled for now
import AdminToolbar from './components/AdminToolbar';
// import UpdateChecker from './backburner/components/UpdateChecker'; // Disabled - backburner component
import UpdateNotification from './components/UpdateNotification';
import UpdateBanner from './components/UpdateBanner';
import BetaPinLayer from './components/beta/BetaPinLayer';
import AdminExpectationLayer from './components/admin/AdminExpectationLayer';
import DisabledElementGuard from './components/admin/DisabledElementGuard';
import AdminZoneLayer from './components/admin/AdminZoneLayer';
import LiveLayoutShifts from './components/admin/LiveLayoutShifts';
import TooltipLayer from './components/TooltipLayer';
import ImpersonationBanner from './components/admin/ImpersonationBanner';
import LegacyAdminGate from './components/admin/LegacyAdminGate';
import SoundBindings from './components/SoundBindings';
import AdminContextPanel from './components/AdminContextPanel';
import ErrorBoundary from './components/ErrorBoundary';
import soundsAPI from './services/soundsAPI';
import { startLearning, track } from './services/learning';
import soundManager from './utils/soundEffects';

// Lazy load pages for better performance
const Login = lazy(() => import('./pages/Login'));
const Register = lazy(() => import('./pages/Register'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Recipes = lazy(() => import('./pages/Recipes'));
// const RecipesNew = lazy(() => import('./backburner/pages/RecipesNew')); // Disabled - backburner
// const PantryNew = lazy(() => import('./backburner/pages/PantryNew')); // Disabled - backburner
const PantryNewV2 = lazy(() => import('./backburner/pages/PantryNewV2')); // Home Inventory
const StagingArea = lazy(() => import('./pages/StagingArea'));
const Household = lazy(() => import('./pages/Household'));
// const MealPlan = lazy(() => import('./pages/MealPlan')); // Disabled
const Statistics = lazy(() => import('./pages/Statistics'));
// const RecipeDiscover = lazy(() => import('./pages/RecipeDiscover')); // Disabled
const Settings = lazy(() => import('./pages/Settings'));
// const History = lazy(() => import('./pages/History')); // Disabled
const Admin = lazy(() => import('./pages/Admin'));
const AdminTraining = lazy(() => import('./pages/AdminTraining'));
const MDLProducts = lazy(() => import('./pages/MDLProducts'));
// const Subscription = lazy(() => import('./pages/Subscription')); // Disabled
// const Premium = lazy(() => import('./pages/Premium')); // Disabled
const IconCollectionGallery = lazy(() => import('./components/IconCollectionGallery'));
// const CustomizationHub = lazy(() => import('./backburner/components/CustomizationHub')); // Disabled - backburner
const IconUploadPanel = lazy(() => import('./components/admin/IconUploadPanel'));
const AdminBetaDashboard = lazy(() => import('./pages/AdminBetaDashboard'));
const AdminBtcs = lazy(() => import('./pages/AdminBtcs'));
const SpiceBlends = lazy(() => import('./pages/SpiceBlends'));
const HomemadeLab = lazy(() => import('./pages/HomemadeLab'));
const MixLab = lazy(() => import('./pages/MixLab'));
const SmoothieLab = lazy(() => import('./pages/SmoothieLab'));
const JamLab = lazy(() => import('./pages/JamLab'));
const DoughLab = lazy(() => import('./pages/DoughLab'));
const MealLab = lazy(() => import('./pages/MealLab'));
const PlateLab = lazy(() => import('./pages/PlateLab'));

// Loading component
const PageLoader = () => (
  <div className="min-h-screen flex items-center justify-center">
    <div className="text-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto mb-4"></div>
      <div className="text-lg">Loading...</div>
    </div>
  </div>
);

const PrivateRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-xl">Loading...</div>
      </div>
    );
  }
  
  return user ? children : <Navigate to="/login" />;
};

const PublicRoute = ({ children }) => {
  const { user, loading } = useAuth();
  
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-xl">Loading...</div>
      </div>
    );
  }
  
  return !user ? children : <Navigate to="/" />;
};

const AnimatedRoutes = () => {
  const location = useLocation();
  
  return (
    <AnimatePresence mode="wait">
      <Suspense fallback={<PageLoader />}>
        <Routes location={location} key={location.pathname}>
        <Route path="/login" element={<PublicRoute><Login /></PublicRoute>} />
        <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
        <Route path="/" element={<PrivateRoute><Dashboard /></PrivateRoute>} />
        {/* <Route path="/recipes" element={<PrivateRoute><RecipesNew /></PrivateRoute>} /> */} {/* Disabled - backburner, will redo */}
        <Route path="/recipes" element={<PrivateRoute><Recipes /></PrivateRoute>} /> {/* Using current Recipes for now */}
        {/* Old kitchen-pantry page retired — always land on Home Inventory */}
        <Route path="/pantry" element={<Navigate to="/pantry-new-v2" replace />} />
        <Route path="/pantry-new-v2" element={<PrivateRoute><PantryNewV2 /></PrivateRoute>} /> {/* Home Inventory */}
        {/* <Route path="/pantry-old" element={<PrivateRoute><PantryNew /></PrivateRoute>} /> */} {/* Disabled - backburner */}
        <Route path="/staging" element={<PrivateRoute><StagingArea /></PrivateRoute>} />
        <Route path="/household" element={<PrivateRoute><Household /></PrivateRoute>} />
        <Route path="/spices" element={<PrivateRoute><SpiceBlends /></PrivateRoute>} />
        <Route path="/lab" element={<PrivateRoute><HomemadeLab /></PrivateRoute>} />
        <Route path="/lab/mix" element={<PrivateRoute><MixLab /></PrivateRoute>} />
        <Route path="/lab/smoothie" element={<PrivateRoute><SmoothieLab /></PrivateRoute>} />
        <Route path="/lab/jam" element={<PrivateRoute><JamLab /></PrivateRoute>} />
        <Route path="/lab/dough" element={<PrivateRoute><DoughLab /></PrivateRoute>} />
        <Route path="/lab/plate" element={<PrivateRoute><PlateLab /></PrivateRoute>} />
        <Route path="/lab/meal" element={<PrivateRoute><MealLab /></PrivateRoute>} />
        {/* <Route path="/meal-plan" element={<PrivateRoute><MealPlan /></PrivateRoute>} /> */} {/* Disabled - will redo with new systems */}
        <Route path="/stats" element={<PrivateRoute><Statistics /></PrivateRoute>} />
        {/* <Route path="/discover" element={<PrivateRoute><RecipeDiscover /></PrivateRoute>} /> */} {/* Disabled - will redo with new systems */}
        <Route path="/settings" element={<PrivateRoute><Settings /></PrivateRoute>} />
        {/* <Route path="/subscription" element={<PrivateRoute><Subscription /></PrivateRoute>} /> */} {/* Disabled - not ready */}
        {/* <Route path="/premium" element={<PrivateRoute><Premium /></PrivateRoute>} /> */} {/* Disabled - not ready */}
        {/* <Route path="/history" element={<PrivateRoute><History /></PrivateRoute>} /> */} {/* Disabled - will redo with new systems */}
        {/* Legacy admin pages — parked behind the legacy_admin_pages flag.
            Everything moved to the admin rail; flip the flag to
            admin_testing in the wiki Flags tab to verify parity. */}
        <Route path="/admin" element={<PrivateRoute><LegacyAdminGate><Admin /></LegacyAdminGate></PrivateRoute>} />
        <Route path="/admin/training" element={<PrivateRoute><LegacyAdminGate><AdminTraining /></LegacyAdminGate></PrivateRoute>} />
        <Route path="/admin/products" element={<PrivateRoute><LegacyAdminGate><MDLProducts /></LegacyAdminGate></PrivateRoute>} />
        <Route path="/admin/beta" element={<PrivateRoute><LegacyAdminGate><AdminBetaDashboard /></LegacyAdminGate></PrivateRoute>} />
        <Route path="/admin/btcs" element={<PrivateRoute><LegacyAdminGate><AdminBtcs /></LegacyAdminGate></PrivateRoute>} />
        <Route path="/icons" element={<PrivateRoute><IconCollectionGallery /></PrivateRoute>} />
        {/* <Route path="/customize" element={<PrivateRoute><CustomizationHub /></PrivateRoute>} /> */} {/* Disabled - backburner, replaced by AES */}
        <Route path="/admin/icons" element={<PrivateRoute><LegacyAdminGate><IconUploadPanel /></LegacyAdminGate></PrivateRoute>} />
        {/* Legacy sidebar paths seeded before migration 046 */}
        <Route path="/dashboard" element={<Navigate to="/" replace />} />
        <Route path="/lists" element={<Navigate to="/" replace />} />
        {/* Catch-all: unknown routes go to the main page instead of rendering blank */}
        <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AnimatePresence>
  );
};

// Wrapper to provide EditorProvider with user context
const LearningPageTracker = () => {
  const location = useLocation();
  useEffect(() => {
    track('app.page', { path: location.pathname });
  }, [location.pathname]);
  return null;
};

const AppWithEditor = () => {
  const { user } = useAuth();

  // Resolve the effective sound config once per session — global flags,
  // category defaults and the user's own picks land in one request, and
  // the manager synthesizes fallbacks for anything missing.
  useEffect(() => {
    if (!user) return;
    startLearning();
    soundsAPI.getPlayConfig()
      .then((cfg) => soundManager.applyConfig(cfg))
      .catch(() => {});
  }, [user]);

  return (
    <EditorProvider userId={user?.is_admin ? user.id : null}>
      <Router>
        <LearningPageTracker />
        {/* <UpdateChecker /> */} {/* Disabled - backburner component */}
        <UpdateNotification />
        <UpdateBanner />
        <AdminToolbar />
        <BetaPinLayer />
        <AdminExpectationLayer />
        <DisabledElementGuard />
        <AdminZoneLayer />
        <LiveLayoutShifts />
        <TooltipLayer />
        <ImpersonationBanner />
        <SoundBindings />
        <AdminContextPanel />
        <AnimatedRoutes />
        <FlyingItemAnimation />
        {/* <MobileBottomNav /> */} {/* Disabled for now */}
      </Router>
    </EditorProvider>
  );
};

// Logged out, the app is literally just the router — no feature providers,
// no global overlays, no listeners, no polls. Every provider below mounts
// real work (scroll/keybind systems, observers, intervals) that used to
// run behind the login screen and starve the main thread right when the
// keyboard was trying to open. Nothing on the public path uses them.
const AppBody = () => {
  const { user } = useAuth();

  if (!user) {
    return (
      <Router>
        <AnimatedRoutes />
      </Router>
    );
  }

  return (
    <FeatureFlagProvider>
      <OptimizationProvider>
        <PreviewModeProvider>
          <CartAnimationProvider>
            <OverlayInteractionProvider>
              <AppWithEditor />
            </OverlayInteractionProvider>
          </CartAnimationProvider>
        </PreviewModeProvider>
      </OptimizationProvider>
    </FeatureFlagProvider>
  );
};

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ThemeProvider>
          <AppBody />
        </ThemeProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
