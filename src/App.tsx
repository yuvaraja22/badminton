import { lazy, Suspense } from 'react';
import { createBrowserRouter, Link, Navigate, RouterProvider, useLocation, useRouteError } from 'react-router';
import { useGroup } from './lib/data/context';
import { UserAuthProvider } from './lib/data/UserAuthProvider';
import { firebaseConfigured } from './lib/firebase';
import { DEFAULT_GROUP_SLUG, getLastGroupSlug, groupHref } from './lib/groups';
import { GroupGate } from './components/layout/GroupGate';
import { Snowfall } from './components/Snowfall';
import { Empty, Spinner } from './components/ui/Card';
import HomePage from './pages/HomePage';
import SessionsPage from './pages/SessionsPage';
import SessionPage from './pages/SessionPage';
import PlanPage from './pages/PlanPage';

// Heavier, less-visited pages load on demand (charts, admin tools, group management).
const NewSessionPage = lazy(() => import('./pages/NewSessionPage'));
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage'));
const PlayersPage = lazy(() => import('./pages/PlayersPage'));
const PlayerPage = lazy(() => import('./pages/PlayerPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const MePage = lazy(() => import('./pages/MePage'));
const TournamentPage = lazy(() => import('./pages/TournamentPage'));
const TournamentAuctionPage = lazy(() => import('./pages/TournamentAuctionPage'));
const TournamentScorerPage = lazy(() => import('./pages/TournamentScorerPage'));
const SessionMatchPage = lazy(() => import('./pages/SessionMatchPage'));
const GroupsPage = lazy(() => import('./pages/GroupsPage'));

function RouteError() {
  const error = useRouteError() as Error | undefined;
  return (
    <div className="mx-auto max-w-md p-6">
      <Empty title="Something went wrong">
        <p>{error?.message ?? 'Unknown error'}</p>
        <Link to="/" className="mt-2 inline-block font-semibold underline">
          Back to home
        </Link>
      </Empty>
    </div>
  );
}

function GroupNotFoundPage() {
  const { href } = useGroup();
  return (
    <Empty title="Page not found">
      <Link to={href('/')} className="font-semibold underline">
        Back to home
      </Link>
    </Empty>
  );
}

/** Root entry ('/' and installed PWA icon): resumes the last group used on this device (defaulting to Bangalore). */
function RootRedirect() {
  return <Navigate to={groupHref(getLastGroupSlug())} replace />;
}

/** Legacy unprefixed WhatsApp links (/sessions/..., /players/..., /tournaments/..., /next/...) route to Bangalore. */
function LegacyRedirect() {
  const { pathname, search, hash } = useLocation();
  const mapped = pathname === '/tournaments' ? '/sessions' : pathname;
  return <Navigate to={`${groupHref(DEFAULT_GROUP_SLUG, mapped)}${search}${hash}`} replace />;
}

function GroupTournamentsRedirect() {
  const { href } = useGroup();
  return <Navigate to={href('/sessions')} replace />;
}

const router = createBrowserRouter([
  { path: '/', element: <RootRedirect />, errorElement: <RouteError /> },
  {
    path: '/groups',
    element: (
      <Suspense fallback={<Spinner />}>
        <GroupsPage />
      </Suspense>
    ),
    errorElement: <RouteError />,
  },

  // Backward-compatible legacy links for the original Bangalore group.
  { path: '/next/:id', element: <LegacyRedirect /> },
  { path: '/sessions', element: <LegacyRedirect /> },
  { path: '/sessions/new', element: <LegacyRedirect /> },
  { path: '/sessions/:id', element: <LegacyRedirect /> },
  { path: '/sessions/:id/matches/:matchId', element: <LegacyRedirect /> },
  { path: '/tournaments', element: <LegacyRedirect /> },
  { path: '/tournaments/:id', element: <LegacyRedirect /> },
  { path: '/tournaments/:id/auction', element: <LegacyRedirect /> },
  { path: '/tournaments/:id/matches/:matchId', element: <LegacyRedirect /> },
  { path: '/leaderboard', element: <LegacyRedirect /> },
  { path: '/players', element: <LegacyRedirect /> },
  { path: '/players/:id', element: <LegacyRedirect /> },
  { path: '/me', element: <LegacyRedirect /> },
  { path: '/admin', element: <LegacyRedirect /> },

  // Group-scoped app routes (/:group/... e.g. /bangalore, /chennai).
  {
    path: '/:group',
    element: <GroupGate />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      // A planned session or tournament: where an invite link lands.
      { path: 'next/:id', element: <PlanPage /> },
      { path: 'sessions', element: <SessionsPage /> },
      { path: 'sessions/new', element: <NewSessionPage /> },
      { path: 'sessions/:id', element: <SessionPage /> },
      { path: 'sessions/:id/matches/:matchId', element: <SessionMatchPage /> },
      // Sessions and tournaments share one list (Play).
      { path: 'tournaments', element: <GroupTournamentsRedirect /> },
      { path: 'tournaments/:id', element: <TournamentPage /> },
      { path: 'tournaments/:id/auction', element: <TournamentAuctionPage /> },
      { path: 'tournaments/:id/matches/:matchId', element: <TournamentScorerPage /> },
      { path: 'leaderboard', element: <LeaderboardPage /> },
      { path: 'players', element: <PlayersPage /> },
      { path: 'players/:id', element: <PlayerPage /> },
      { path: 'me', element: <MePage /> },
      { path: 'admin', element: <AdminPage /> },
      { path: '*', element: <GroupNotFoundPage /> },
    ],
  },
]);

function SetupNeeded() {
  return (
    <div className="mx-auto max-w-lg p-6">
      <Empty title="Firebase isn't configured yet">
        <p>
          Set the <code>VITE_FIREBASE_*</code> environment variables (see <code>.env.example</code> and the README), then redeploy.
        </p>
      </Empty>
    </div>
  );
}

export default function App() {
  if (!firebaseConfigured) return <SetupNeeded />;
  return (
    <UserAuthProvider>
      <RouterProvider router={router} />
      <Snowfall />
    </UserAuthProvider>
  );
}
