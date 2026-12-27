import { mediaSourceFailed } from './mediaPlayback'
import { useMediaRetry } from '../hooks/useMediaRetry'
import { mediaTransition } from '../../scene/mediaTransition'
import { useHDAssetsEnabled } from 'service/useHDAssetsEnabled'
import {
  Fragment,
  useMemo,
  useRef,
  useState,
  useEffect,
  FunctionComponent,
  useCallback,
} from 'react'
import { cloneDeep, uniqBy } from 'lodash'
import { Canvas, useThree, useFrame } from '@react-three/fiber'
import {
  TextureLoader,
  Mesh,
  ShaderMaterial,
  ShaderMaterialParameters,
  Camera,
  Object3D,
} from 'three'
import panoShader from '../shader/panoChunk'
import { isCastActive, Gamestates } from 'morpheus/gamestate/isActive'
import { getAssetUrl } from 'service/gamedb'
import { Scene, PanoCast, PanoAnim } from '../types'
import usePanoChunk, { PanoAnimationMediaLayer } from '../hooks/panoChunk'
import {
  getActivePanoAnimations,
  getActivePanoControls,
  getPanoAnimationPlacements,
} from '../panoAnimation'
import useCastMedia from '../hooks/useCastMedia'
import { calculateControlledFrameOperation } from '../hooks/useRenderables/transforms'
import Images from './Images'
import {
  clampPitch,
  rendererYawToAuthoredPanoramaAngle,
} from '../../scene/panoramaCoordinates'
import loggerFactory from 'utils/logger'
import type { SceneTransitionRequest } from '../../scene/types'
import type { ScenePresentationRequest } from '../presentation'

const logger = loggerFactory('WebGl')

enum SceneType {
  VIDEO,
  IMAGE,
  PANO,
  PANO_ANIM,
}
export type WEBGL_SCENE_TYPE = keyof typeof SceneType

export interface WebGlSceneElement {
  type: WEBGL_SCENE_TYPE
}
export type WebGlScene = WebGlSceneElement[]

interface GlStageProps {
  stageScenes: Scene[]
  pendingScenes?: Scene[]
  enteringScene?: Scene
  exitingScene?: Scene
  gamestates: Gamestates
  setCamera: (c: Camera | undefined) => void
  setPanoObject: (o: Object3D | undefined) => void
  rotation: { x: number; y: number; offsetX: number }
  volume: number
  onSceneAssetsReady?: (sceneId: number) => void
  presentation?: ScenePresentationRequest
  onScenePresented?: (presentation: ScenePresentationRequest) => void
  onTransition?: (transition: SceneTransitionRequest) => void
}

function findActivePanoScene(
  stageScenes: readonly Scene[],
  gamestates: Gamestates
): Scene | undefined {
  return stageScenes.find((scene) =>
    scene.casts.some(
      (cast) => cast.__t === 'PanoCast' && isCastActive({ cast, gamestates })
    )
  )
}

const WebGlScene = ({
  rotation,
  gamestates,
  setCamera,
  setPanoObject,
  stageScenes,
  pendingScenes = [],
  onSceneAssetsReady,
  presentation,
  onScenePresented,
  animationLayers,
  controlImages,
  readyAnimationCastIds,
  requiredAnimationCastIds,
  textureAttempt,
  onTextureError,
}: GlStageProps & {
  textureAttempt: number
  onTextureError: () => void
  controlImages: ReadonlyMap<number, HTMLImageElement>
  animationLayers: readonly PanoAnimationMediaLayer[]
  readyAnimationCastIds: ReadonlySet<number>
  requiredAnimationCastIds: ReadonlySet<number>
}) => {
  const onStagePanoScene = useMemo(
    () => findActivePanoScene(stageScenes, gamestates),
    [stageScenes, gamestates]
  )
  const onStagePano: PanoCast | undefined = useMemo(() => {
    return onStagePanoScene?.casts.find(
      (cast): cast is PanoCast =>
        cast.__t === 'PanoCast' && isCastActive({ cast, gamestates })
    )
  }, [onStagePanoScene, gamestates])

  // Find pano casts in pending scenes for preloading
  const pendingPanoCasts = useMemo(() => {
    return pendingScenes.flatMap((scene) => {
      const panoCast = scene.casts.find(
        (cast): cast is PanoCast =>
          cast.__t === 'PanoCast' && isCastActive({ cast, gamestates })
      )
      if (!panoCast) return []
      return [
        {
          sceneId: scene.sceneId,
          panoCast,
          panoAnimationCastIds: getActivePanoAnimations(
            scene.casts,
            gamestates
          ).map((cast) => cast.castId),
          controlIds: getActivePanoControls(scene.casts, gamestates).map(
            (cast) => cast.castId
          ),
        },
      ]
    })
  }, [pendingScenes, gamestates])

  const meshRef = useRef<Mesh | null>(null)
  const panoUrl = onStagePano && getAssetUrl(onStagePano.fileName, 'png')
  const textureLoader = useMemo(() => new TextureLoader(), [])
  const [texImage, setTexImage] = useState<HTMLImageElement>()
  const [texSceneId, setTexSceneId] = useState<number>()
  const [texUrl, setTexUrl] = useState<string>()
  const loadingPanoRef = useRef<{ sceneId: number; url: string } | undefined>(
    undefined
  )
  const activePanoSceneIdRef = useRef<number | undefined>(undefined)
  const activePanoUrlRef = useRef<string | undefined>(undefined)
  activePanoSceneIdRef.current = onStagePanoScene?.sceneId
  activePanoUrlRef.current = panoUrl

  // Track which pending scenes have their textures ready
  const pendingSceneReadyRef = useRef<Map<number, string>>(new Map())
  const preloadingSceneUrlsRef = useRef<Map<number, string>>(new Map())
  const [preloadedTextures, setPreloadedTextures] = useState<
    Map<number, { image: HTMLImageElement; url: string }>
  >(new Map())

  // Preload textures for pending scenes
  useEffect(() => {
    if (!pendingPanoCasts.length) return

    for (const { sceneId, panoCast } of pendingPanoCasts) {
      const url = getAssetUrl(panoCast.fileName, 'png')
      if (pendingSceneReadyRef.current.get(sceneId) === url) continue
      if (preloadedTextures.get(sceneId)?.url === url) continue
      if (preloadingSceneUrlsRef.current.get(sceneId) === url) continue
      logger.info({ sceneId, url }, 'Preloading pano texture for pending scene')
      preloadingSceneUrlsRef.current.set(sceneId, url)

      textureLoader.load(
        url,
        (tex) => {
          tex.flipY = false
          if (preloadingSceneUrlsRef.current.get(sceneId) !== url) {
            tex.dispose()
            return
          }
          preloadingSceneUrlsRef.current.delete(sceneId)
          setPreloadedTextures((prev) =>
            new Map(prev).set(sceneId, { image: tex.image, url })
          )
          logger.info({ sceneId }, 'Pending scene pano texture ready')
        },
        undefined,
        (error) => {
          if (preloadingSceneUrlsRef.current.get(sceneId) !== url) {
            return
          }
          preloadingSceneUrlsRef.current.delete(sceneId)
          onTextureError()
          logger.error({ sceneId, error }, 'Pending pano texture failed')
        }
      )
    }
  }, [
    pendingPanoCasts,
    textureLoader,
    preloadedTextures,
    textureAttempt,
    onTextureError,
  ])

  // Notify when pending scene textures are ready
  useEffect(() => {
    if (!onSceneAssetsReady) return

    for (const {
      sceneId,
      panoCast,
      panoAnimationCastIds,
      controlIds,
    } of pendingPanoCasts) {
      const url = getAssetUrl(panoCast.fileName, 'png')
      if (pendingSceneReadyRef.current.get(sceneId) === url) continue
      const animationsReady = panoAnimationCastIds.every((castId) =>
        readyAnimationCastIds.has(castId)
      )
      if (
        preloadedTextures.get(sceneId)?.url === url &&
        animationsReady &&
        controlIds.every((id) => controlImages.has(id))
      ) {
        pendingSceneReadyRef.current.set(sceneId, url)
        onSceneAssetsReady(sceneId)
      }
    }
  }, [
    pendingPanoCasts,
    preloadedTextures,
    onSceneAssetsReady,
    readyAnimationCastIds,
    controlImages,
  ])

  // Reset ready tracking when pending scenes change
  useEffect(() => {
    const retainedSceneIds = new Set(pendingScenes.map((s) => s.sceneId))
    if (onStagePanoScene) {
      retainedSceneIds.add(onStagePanoScene.sceneId)
    }
    for (const id of pendingSceneReadyRef.current.keys()) {
      if (!retainedSceneIds.has(id)) {
        pendingSceneReadyRef.current.delete(id)
      }
    }
    for (const id of preloadingSceneUrlsRef.current.keys()) {
      if (!retainedSceneIds.has(id)) {
        preloadingSceneUrlsRef.current.delete(id)
      }
    }
    // Clean up preloaded textures for scenes no longer pending
    setPreloadedTextures((prev) => {
      const next = new Map(prev)
      let changed = false
      for (const id of next.keys()) {
        if (!retainedSceneIds.has(id)) {
          next.delete(id)
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [onStagePanoScene, pendingScenes])

  useEffect(() => {
    if (!panoUrl || !onStagePanoScene) {
      return
    }
    const preloadedTexture = preloadedTextures.get(onStagePanoScene.sceneId)
    if (preloadedTexture?.url === panoUrl) {
      loadingPanoRef.current = undefined
      setTexImage(preloadedTexture.image)
      setTexSceneId(onStagePanoScene.sceneId)
      setTexUrl(panoUrl)
      return
    }
    const loadingPano = loadingPanoRef.current
    if (
      (texSceneId === onStagePanoScene.sceneId && texUrl === panoUrl) ||
      (loadingPano?.sceneId === onStagePanoScene.sceneId &&
        loadingPano.url === panoUrl)
    ) {
      return
    }
    const loadingSceneId = onStagePanoScene.sceneId
    const loadingRequest = { sceneId: loadingSceneId, url: panoUrl }
    loadingPanoRef.current = loadingRequest
    const tex = textureLoader.load(
      panoUrl,
      (t) => {
        if (
          activePanoSceneIdRef.current !== loadingSceneId ||
          activePanoUrlRef.current !== panoUrl
        ) {
          if (loadingPanoRef.current === loadingRequest) {
            loadingPanoRef.current = undefined
          }
          return
        }
        setTexImage(t.image)
        setTexSceneId(loadingSceneId)
        setTexUrl(panoUrl)
        loadingPanoRef.current = undefined
      },
      undefined,
      (error) => {
        if (loadingPanoRef.current !== loadingRequest) return
        loadingPanoRef.current = undefined
        if (
          activePanoSceneIdRef.current !== loadingSceneId ||
          activePanoUrlRef.current !== panoUrl
        )
          return
        onTextureError()
        logger.error({ sceneId: loadingSceneId, error }, 'Pano texture failed')
      }
    )
    if (tex) {
      tex.flipY = false
    }
  }, [
    onStagePanoScene,
    panoUrl,
    preloadedTextures,
    texSceneId,
    textureAttempt,
    onTextureError,
    textureLoader,
    texUrl,
  ])
  const controls = useMemo(
    () => getActivePanoControls(onStagePanoScene?.casts ?? [], gamestates),
    [gamestates, onStagePanoScene]
  )
  const controlLayers = useMemo(
    () =>
      controls.flatMap((cast) => {
        const img = controlImages.get(cast.castId)
        if (!img) return []
        return getPanoAnimationPlacements({
          cast,
          offsetX: rotation.offsetX,
        }).map((placement) =>
          calculateControlledFrameOperation({
            cast,
            img,
            gamestates,
            rect: {
              x: placement.destinationX,
              y: placement.destinationY,
              sizeX: placement.width,
              sizeY: placement.height,
            },
          })
        )
      }),
    [controlImages, controls, gamestates, rotation.offsetX]
  )
  const { texture, updateAnimationFrames } = usePanoChunk(
    texImage,
    rotation.offsetX,
    animationLayers,
    controlLayers
  )
  const ref = useRef<ShaderMaterial>(null)
  const { camera } = useThree()
  const presentedTokenRef = useRef<number | undefined>(undefined)
  const requiredAnimationsPresented = useMemo(() => {
    const layeredCastIds = new Set(
      animationLayers.map((layer) => layer.cast.castId)
    )
    return [...requiredAnimationCastIds].every(
      (castId) =>
        readyAnimationCastIds.has(castId) && layeredCastIds.has(castId)
    )
  }, [animationLayers, readyAnimationCastIds, requiredAnimationCastIds])

  useEffect(() => {
    if (camera) {
      camera.lookAt(0, 0, 1)
    }
    setCamera(camera)
  }, [camera])

  useFrame(() => {
    updateAnimationFrames()
    if (ref.current) {
      ref.current.uniforms.yaw.value = rendererYawToAuthoredPanoramaAngle(
        (rotation.x * 3600) / 3072
      )
      ref.current.uniforms.pitch.value = clampPitch(rotation.y)
      ref.current.uniforms.chunkStart.value = rotation.offsetX
    }
  })

  // useFrame runs before Three submits the draw. Report the matching texture
  // only after the mesh has actually rendered, retrying on subsequent frames.
  const reportPresentation = () => {
    if (
      presentation &&
      presentation.sceneId === onStagePanoScene?.sceneId &&
      texSceneId === presentation.sceneId &&
      texUrl === panoUrl &&
      presentation.token !== presentedTokenRef.current &&
      texture &&
      texture.version > 0 &&
      ref.current?.uniforms.panoTexture.value === texture &&
      requiredAnimationsPresented &&
      controls.every((cast) => controlImages.has(cast.castId))
    ) {
      presentedTokenRef.current = presentation.token
      onScenePresented?.(presentation)
    }
  }

  const shaderArgs = useMemo<[ShaderMaterialParameters]>(
    () => [cloneDeep(panoShader)],
    []
  )

  // IMPORTANT: this ref callback must be stable. If it's recreated every render,
  // React will call the previous ref with `null` and the new ref with the object,
  // which would repeatedly trigger `setPanoObject` and cause an update loop.
  const handleMeshRef = useCallback(
    (object: Mesh | null) => {
      if (meshRef.current === object) {
        return
      }
      meshRef.current = object
      setPanoObject(object ?? undefined)
    },
    [setPanoObject]
  )
  return (
    <Fragment>
      <mesh
        ref={handleMeshRef}
        frustumCulled={false}
        onAfterRender={reportPresentation}
      >
        <planeGeometry args={[2, 2]} />
        <shaderMaterial
          attach="material"
          ref={ref}
          args={shaderArgs}
          uniforms-panoTexture-value={texture}
        />
      </mesh>
    </Fragment>
  )
}

interface PanoAnimationVideoProps {
  cast: PanoAnim
  active: boolean
  onEnded: (cast: PanoAnim) => void
  onMediaRef: (castId: number, media: HTMLVideoElement | null) => void
  onReady: (castId: number) => void
}

const PanoAnimationVideo = ({
  cast,
  active,
  onEnded,
  onMediaRef,
  onReady,
}: PanoAnimationVideoProps) => {
  const hdEnabled = useHDAssetsEnabled()
  const mediaRef = useRef<HTMLVideoElement | null>(null)
  const { attempt, fail } = useMediaRetry()
  const handleMediaRef = useCallback(
    (media: HTMLVideoElement | null) => {
      mediaRef.current = media
      onMediaRef(cast.castId, media)
      if (media && media.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        onReady(cast.castId)
      }
    },
    [cast.castId, onMediaRef, onReady]
  )

  useEffect(() => {
    const media = mediaRef.current
    if (!media) {
      return
    }
    if (mediaSourceFailed(media)) fail()
    if (!active || (!cast.looping && cast.actionAtEnd === 0)) {
      media.pause()
      return
    }
    let cancelled = false
    void media.play().catch((error: Error) => {
      if (cancelled) return
      logger.error({ castId: cast.castId, error }, 'Panorama animation failed')
      fail()
    })
    return () => {
      cancelled = true
    }
  }, [active, cast.actionAtEnd, cast.looping, cast.castId, attempt, fail])

  return (
    <video
      key={attempt}
      ref={handleMediaRef}
      onError={(event) => {
        if (event.target === event.currentTarget) fail()
      }}
      style={{ display: 'none' }}
      autoPlay={active && (cast.looping || cast.actionAtEnd !== 0)}
      crossOrigin="anonymous"
      loop={cast.looping}
      muted
      playsInline
      preload="auto"
      onCanPlayThrough={() => onReady(cast.castId)}
      onEnded={() => onEnded(cast)}
    >
      <source
        src={getAssetUrl(`${cast.fileName}.webm`, undefined, hdEnabled)}
        type="video/webm"
      />
      <source
        src={getAssetUrl(`${cast.fileName}.mp4`, undefined, hdEnabled)}
        type="video/mp4"
        onError={fail}
      />
    </video>
  )
}

const WebGl: FunctionComponent<
  GlStageProps & {
    width: number
    height: number
    left: number
    top: number
  }
> = (props) => {
  const hdEnabled = useHDAssetsEnabled()
  const textureRetry = useMediaRetry()
  const activePanoScene = useMemo(
    () => findActivePanoScene(props.stageScenes, props.gamestates),
    [props.gamestates, props.stageScenes]
  )
  const [controlImages, registerControl] = useCastMedia<HTMLImageElement>()
  const controls = useMemo(
    () =>
      uniqBy(
        [
          ...getActivePanoControls(
            activePanoScene?.casts ?? [],
            props.gamestates
          ),
          ...(props.pendingScenes ?? []).flatMap((scene) =>
            getActivePanoControls(scene.casts, props.gamestates)
          ),
        ],
        (cast) => cast.castId
      ),
    [activePanoScene, props.gamestates, props.pendingScenes]
  )
  const activePanoAnimations = useMemo(
    () =>
      activePanoScene
        ? getActivePanoAnimations(activePanoScene.casts, props.gamestates)
        : [],
    [activePanoScene, props.gamestates]
  )
  const pendingPanoAnimations = useMemo(
    () =>
      props.pendingScenes?.flatMap((scene) =>
        getActivePanoAnimations(scene.casts, props.gamestates)
      ) ?? [],
    [props.gamestates, props.pendingScenes]
  )
  const panoAnimationsToLoad = useMemo(() => {
    const castsById = new Map<number, PanoAnim>()
    for (const cast of [...activePanoAnimations, ...pendingPanoAnimations]) {
      castsById.set(cast.castId, cast)
    }
    return [...castsById.values()]
  }, [activePanoAnimations, pendingPanoAnimations])
  const activePanoAnimationCastIds = useMemo(
    () => new Set(activePanoAnimations.map((cast) => cast.castId)),
    [activePanoAnimations]
  )
  const [readyAnimationCastIds, setReadyAnimationCastIds] = useState<
    ReadonlySet<number>
  >(new Set())
  useEffect(() => {
    const retainedCastIds = new Set(
      panoAnimationsToLoad.map((cast) => cast.castId)
    )
    setReadyAnimationCastIds((previous) => {
      const next = new Set(
        [...previous].filter((castId) => retainedCastIds.has(castId))
      )
      return next.size === previous.size ? previous : next
    })
  }, [panoAnimationsToLoad])
  const handleAnimationReady = useCallback((castId: number) => {
    setReadyAnimationCastIds((previous) => {
      if (previous.has(castId)) {
        return previous
      }
      return new Set(previous).add(castId)
    })
  }, [])
  const [animationMedia, setAnimationMedia] = useState<
    ReadonlyMap<number, HTMLVideoElement>
  >(new Map())
  const handleMediaRef = useCallback(
    (castId: number, media: HTMLVideoElement | null) => {
      setAnimationMedia((previous) => {
        if (media && previous.get(castId) === media) {
          return previous
        }
        if (!media && !previous.has(castId)) {
          return previous
        }
        const next = new Map(previous)
        if (media) {
          next.set(castId, media)
        } else {
          next.delete(castId)
        }
        return next
      })
    },
    []
  )
  const animationLayers = useMemo(
    () =>
      activePanoAnimations.flatMap((cast) => {
        const media = animationMedia.get(cast.castId)
        return media ? [{ cast, media }] : []
      }),
    [activePanoAnimations, animationMedia]
  )
  const handleAnimationEnded = useCallback(
    (cast: PanoAnim) => {
      if (!activePanoScene || !props.onTransition) {
        return
      }
      const transition = mediaTransition(cast, activePanoScene.sceneId)
      if (transition) props.onTransition(transition)
    },
    [activePanoScene, props.onTransition]
  )

  // Keep a single WebGL context across panorama / movie transitions.
  // WebKit counts recently detached contexts against its page limit.
  // Drop the mesh and textures and stop rendering while the stage is flat.
  const hasPanorama = !!activePanoScene || !!props.pendingScenes?.length

  return (
    <Fragment>
      <Canvas
        data-testid="panorama-renderer"
        frameloop={activePanoScene ? 'always' : 'demand'}
        // Scene transitions copy the composed stage into a 2D cover canvas.
        // Keep the last pano frame readable after WebGL presents it.
        gl={{ preserveDrawingBuffer: true }}
        camera={{
          fov: 51.75,
          aspect: 640 / 420,
          near: 0.01,
          far: 1000,
          position: [0, 0, 0.09] as const,
        }}
        style={{
          position: 'absolute',
          display: hasPanorama ? 'block' : 'none',
          cursor: 'none',
          left: `${props.left}px`,
          top: `${props.top}px`,
          width: `${props.width}px`,
          height: `${props.height}px`,
          zIndex: 0,
        }}
      >
        {hasPanorama && (
          <WebGlScene
            {...props}
            textureAttempt={textureRetry.attempt}
            onTextureError={textureRetry.fail}
            controlImages={controlImages}
            animationLayers={animationLayers}
            readyAnimationCastIds={readyAnimationCastIds}
            requiredAnimationCastIds={activePanoAnimationCastIds}
          />
        )}
      </Canvas>
      <Images movieSpecialCasts={controls} onImageCastLoad={registerControl} />
      {panoAnimationsToLoad.map((cast) => (
        <PanoAnimationVideo
          key={`${cast.castId}:${getAssetUrl(cast.fileName, 'mp4', hdEnabled)}:${cast.frame}`}
          cast={cast}
          active={activePanoAnimationCastIds.has(cast.castId)}
          onEnded={handleAnimationEnded}
          onMediaRef={handleMediaRef}
          onReady={handleAnimationReady}
        />
      ))}
    </Fragment>
  )
}

export default WebGl
