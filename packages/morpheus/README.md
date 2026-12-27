
[![Build Status](http://drone.soapbubble.online/api/badges/soap-bubble/morpheus/status.svg)](http://drone.soapbubble.online/soap-bubble/morpheus)

# Morpheus
Open source implementation of a game engine that can play Morpheus

## Authored clip timing

The player uses the original SD frame rate for frame numbers in both video
editions. After changing the timed casts or re-encoding their SD media, run
the following from the repository root with `ffprobe` on the path. The last
argument is the local directory containing `GameDB`.

```sh
nvm use
node packages/morpheus/scripts/measure-clip-rates.mjs packages/www/public
```

Review `client/js/service/clip-frame-rates.ts` with the map change. The web
gameplay tests check coverage of the timed movies. The original map and
media are read-only inputs.

# History
What started as an attempt to rewrite the game in Qt/QML turned into a web app after a successful attempt (at the genesis of the repository) to create a WebGL implementation of a panorama.  Much of the development of this repo was streamed live on [twitch.tv/morpheusdev](https://www.twitch.tv/morpheusdev) and  and [facebook.com/MorpheusGame](https://www.facebook.com/MorpheusGame/).

# Get Involved
 - Play the game at [soapbubble.online](https://soapbubble.online)
 - [Log issues](https://github.com/CaptEmulation/morpheus/issues)
 - Follow [@dev_morpheus on twitter](https://twitter.com/dev_morpheus)
 - [Like Morpheus on Facebook](https://www.facebook.com/MorpheusGame/)
