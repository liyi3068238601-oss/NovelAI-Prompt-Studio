// Offline, read-only. Test against the same model pools the studio actually serves.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {themeOf, sceneWeight, relatedOptions} from '../studio/scenes.js'

for (const [input, theme] of [
  ['1girl, 1.3::tropical_beach::, sunset', '海边'], ['night, cityscape', '城市夜景'],
  ['rain, street', '雨天'], ['indoors, café, rain', '咖啡馆'], ['snowy forest', '雪景'],
  ['library', '图书馆'], ['school uniform, classroom', '教室'], ['rose garden', '花园'],
  ['forest, night', '森林'], ['indoors', '室内'], ['beach, city', '海边'],
  ['negative space, depth of field, space buns, sea of clouds', ''], ['-1::beach::', ''],
]) assert.equal(themeOf(input), theme, input)

for (const [id, value, context] of [
  ['scene', 'library', 'beach'], ['scene', 'beach', 'indoors'],
  ['light', 'sunlight', 'night'], ['time', 'noon', 'midnight'],
  ['outfit', 'winter coat', 'tropical beach'], ['outfit', 'sandals', 'snow'],
  ['camera', 'from below', 'from above'], ['framing', 'portrait', 'wading'],
  ['pose', 'wading', 'close-up'], ['effect', 'snowflakes', 'summer'],
]) assert.equal(sceneWeight(id, value, context), 0, value)

for (const [id, value] of [
  ['time', 'sunset'], ['light', 'reflected light'], ['outfit', 'white dress'],
  ['outfit', 'straw hat'], ['pose', 'wading'], ['object', 'seashell'],
  ['effect', 'sea breeze'], ['framing', 'wide shot'], ['expression', 'smile'],
]) assert.ok(sceneWeight(id, value, 'beach') > 1, value)

const data = JSON.parse(execFileSync('python', ['-B','-X','utf8','-c',
  "from tools.studio_pools import handle; import json; print(json.dumps([handle({'model':m})['pools'] for m in ('N4.5','N5')]))"
], {cwd: new URL('../', import.meta.url)}))
const themes = new Set()
let scenes = 0
for (const pools of data) {
  for (const {prompt} of pools.scene) {
    const theme = themeOf(prompt)
    assert.ok(theme, prompt)
    themes.add(theme)
    scenes++
    for (const id of ['outfit','pose','object','effect']) {
      const rows = relatedOptions(id, prompt)
      assert.ok(rows.length, id + ' ' + prompt)
      for (const row of rows) {
        assert.equal(row.kind, 'theme')
        assert.ok(row.title && row.source.includes('自编') && sceneWeight(id, row.prompt, prompt) > 1)
        assert.doesNotMatch(row.prompt, /\b(?:girl|boy|solo|1girl|1boy)\b/)
        if (id === 'outfit') assert.doesNotMatch(row.prompt, /\b(?:hair|eyes|standing|holding|looking|walking)\b/)
      }
    }
  }
}
console.log('Scene links OK', scenes, 'entries in two pools,', themes.size, 'themes')
