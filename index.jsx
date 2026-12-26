// Stable install entry. The platform compiles the manifest-declared source tree.
import App from './src/app.jsx'
import SaveFromChat from './src/ui/SaveFromChat.jsx'

// Notes draws its Save to Notes component when Möbius opens one (component-v1).
export const appBlockSessions = true

export default function Notes(props) {
  const session = props.blockSession
  if (!session) return <App {...props} />
  return session.features?.includes('component-v1') ? <SaveFromChat appId={props.appId} session={session} /> : null
}
