import { createContext } from 'react'
import type { QueryClient } from './queryClient'

export const QueryContext = createContext<QueryClient | null>(null)
