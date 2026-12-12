import { lazy } from 'react'
import { createBrowserRouter } from 'react-router'

import { AppLayout } from './layout/AppLayout'

// Cada tela é um pedaço separado do JavaScript, carregado só quando aberta.
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Transactions = lazy(() => import('./pages/Transactions'))
const Accounts = lazy(() => import('./pages/Accounts'))
const Cards = lazy(() => import('./pages/Cards').then((m) => ({ default: m.CardsPage })))
const CardDetail = lazy(() => import('./pages/Cards').then((m) => ({ default: m.CardDetailPage })))
const Installments = lazy(() => import('./pages/Installments'))
const Subscriptions = lazy(() => import('./pages/Subscriptions'))
const Calendar = lazy(() => import('./pages/Calendar'))
const Reports = lazy(() => import('./pages/Reports'))
const Profile = lazy(() => import('./pages/Profile'))
const NotFound = lazy(() => import('./pages/NotFound'))

export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'lancamentos', element: <Transactions /> },
      { path: 'contas', element: <Accounts /> },
      { path: 'cartoes', element: <Cards /> },
      { path: 'cartoes/:id', element: <CardDetail /> },
      { path: 'parcelamentos', element: <Installments /> },
      { path: 'assinaturas', element: <Subscriptions /> },
      { path: 'calendario', element: <Calendar /> },
      { path: 'relatorios', element: <Reports /> },
      { path: 'perfil', element: <Profile /> },
      { path: '*', element: <NotFound /> },
    ],
  },
])
