// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
//
// A real, decoded video without a binary file in the repository: draws a
// moving pattern on a canvas, records RECORD_MS of it with MediaRecorder
// (WebM), then plays that recording in a loop in every `<video data-generated>`
// on the page. Playback therefore goes through the media decoder, as a video
// file would. `<html data-video-state>` is `recording`, `playing`, or
// `failed:<reason>` – a run reads it before it measures.
;(function () {
  'use strict'
  var RECORD_MS = 3000
  var WIDTH = 640
  var HEIGHT = 360
  var root = document.documentElement

  function fail(reason) {
    root.dataset.videoState = 'failed:' + reason
  }

  function draw(ctx, frame) {
    ctx.fillStyle = 'hsl(' + ((frame * 3) % 360) + ', 60%, 35%)'
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
    ctx.fillStyle = 'white'
    ctx.fillRect((frame * 7) % WIDTH, HEIGHT / 2 - 20, 40, 40)
    ctx.font = '32px sans-serif'
    ctx.fillText('frame ' + frame, 20, 48)
  }

  function start() {
    var videos = document.querySelectorAll('video[data-generated]')
    if (videos.length === 0) return
    if (typeof MediaRecorder === 'undefined') return fail('no MediaRecorder')
    var canvas = document.createElement('canvas')
    canvas.width = WIDTH
    canvas.height = HEIGHT
    var ctx = canvas.getContext('2d')
    var frame = 0
    var drawing = true
    ;(function tick() {
      if (!drawing) return
      draw(ctx, frame++)
      requestAnimationFrame(tick)
    })()
    var chunks = []
    var recorder
    try {
      recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: 'video/webm' })
    } catch (error) {
      return fail(error && error.message ? error.message : 'recorder')
    }
    recorder.ondataavailable = function (e) { if (e.data.size > 0) chunks.push(e.data) }
    recorder.onstop = function () {
      drawing = false
      var url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
      var plays = Array.prototype.map.call(videos, function (video) {
        video.muted = true
        video.loop = true
        video.src = url
        return video.play()
      })
      Promise.all(plays).then(
        function () { root.dataset.videoState = 'playing' },
        function (error) { fail(error && error.message ? error.message : 'play') }
      )
    }
    root.dataset.videoState = 'recording'
    recorder.start()
    setTimeout(function () { recorder.stop() }, RECORD_MS)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
