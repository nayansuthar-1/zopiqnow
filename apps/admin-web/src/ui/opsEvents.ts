import { createContext, useContext } from 'react'

export const OpsEventsContext = createContext({ revision: 0, live: false })
export const useOpsEvents = () => useContext(OpsEventsContext)
