/** Shared by both sides of a browser call. */
export async function openMedia(video: boolean) {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { width: { ideal: 960 }, height: { ideal: 540 } } : false })
  } catch {
    throw new Error(video ? 'Allow the camera and microphone in your browser, then try again.' : 'Allow the microphone in your browser, then try again.')
  }
}

export function newPeer(local: MediaStream, onStream: (s: MediaStream) => void, onLost: () => void) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }, { urls: 'stun:stun.l.google.com:19302' }] })
  local.getTracks().forEach((t) => pc.addTrack(t, local))
  pc.ontrack = (e) => onStream(e.streams[0])
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') onLost() }
  return pc
}

/** Collects network routes for up to three seconds, so one message each way is enough. */
export async function describe(pc: RTCPeerConnection, d: RTCSessionDescriptionInit) {
  await pc.setLocalDescription(d)
  if (pc.iceGatheringState !== 'complete') {
    await new Promise<void>((done) => {
      const t = setTimeout(done, 3000)
      pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done() } })
    })
  }
  return pc.localDescription!.sdp
}
export const stop = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop())
