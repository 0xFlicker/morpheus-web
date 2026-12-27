import { useMediaRetry } from '../hooks/useMediaRetry'
import React, { useLayoutEffect, useRef } from 'react'
import { useHDAssetsEnabled } from 'service/useHDAssetsEnabled'
import { getAssetUrl } from 'service/gamedb'
import { isMovieSpecialCast } from '../matchers'
import type { MovieCast } from '../types'

type RegisterImage = (castId: number, image: HTMLImageElement | null) => void

function CastImage({
  url,
  castId,
  register,
}: {
  url: string
  castId: number
  register: RegisterImage
}) {
  const ref = useRef<HTMLImageElement>(null)
  const { attempt, fail } = useMediaRetry()
  useLayoutEffect(() => {
    const image = ref.current
    // A tiny sprite or server-rendered still can finish before hydration.
    if (image?.complete) {
      if (image.naturalWidth > 0) register(castId, image)
      else fail()
    }
    return () => register(castId, null)
  }, [register, castId, attempt, fail])

  return (
    <img
      key={attempt}
      ref={ref}
      alt=""
      hidden
      data-cast-id={castId}
      crossOrigin="anonymous"
      src={url}
      onLoad={(event) => register(castId, event.currentTarget)}
      onError={fail}
    />
  )
}

export default function Images({
  movieSpecialCasts,
  onImageCastLoad,
}: {
  movieSpecialCasts: MovieCast[]
  onImageCastLoad: RegisterImage
}) {
  const hdEnabled = useHDAssetsEnabled()
  return (
    <React.Fragment>
      {movieSpecialCasts.map((cast) => {
        const path =
          isMovieSpecialCast(cast) && cast.image
            ? `${cast.fileName}.${cast.startFrame}`
            : cast.fileName
        const url = getAssetUrl(path, 'png', hdEnabled)
        return (
          <CastImage
            key={`${cast.castId}:${url}`}
            castId={cast.castId}
            url={url}
            register={onImageCastLoad}
          />
        )
      })}
    </React.Fragment>
  )
}
