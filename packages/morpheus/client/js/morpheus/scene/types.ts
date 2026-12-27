export type SceneTransitionRequest = {
  sceneId: number
  dissolve: boolean
  startAngle?: number
  sweep?: { yaw3600: number; pitch: number }
  sourceCastId?: number
  mode?: 'goBack'
}
