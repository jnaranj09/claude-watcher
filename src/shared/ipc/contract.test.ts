import { describe, it, expect } from 'vitest'
import { CH } from './contract'

describe('the CH channel registry', () => {
  it('has no duplicate channel names (a duplicate would cross-wire two handlers)', () => {
    const values = Object.values(CH)
    expect(new Set(values).size).toBe(values.length)
  })

  it('names the tag channels domain:action', () => {
    expect(CH.tagsList).toBe('tags:list')
    expect(CH.tagsSave).toBe('tags:save')
    expect(CH.tagsDelete).toBe('tags:delete')
    expect(CH.sessionTag).toBe('session:tag')
    expect(CH.pastSessionTag).toBe('past-sessions:tag')
    expect(CH.pastSessionsChanged).toBe('past-sessions:changed')
  })

  it('names the rule channels domain:action', () => {
    expect(CH.rulesList).toBe('rules:list')
    expect(CH.rulesSave).toBe('rules:save')
    expect(CH.rulesDelete).toBe('rules:delete')
    expect(CH.rulesMove).toBe('rules:move')
  })

  it('names the goal channels domain:action', () => {
    expect(CH.goalsList).toBe('goals:list')
    expect(CH.goalsSaveGoal).toBe('goals:save-goal')
    expect(CH.goalsDeleteGoal).toBe('goals:delete-goal')
    expect(CH.goalsPickFolder).toBe('goals:pick-folder')
    expect(CH.goalsSetSaveToFile).toBe('goals:set-save-to-file')
    expect(CH.goalsSaveTask).toBe('goals:save-task')
    expect(CH.goalsDeleteTask).toBe('goals:delete-task')
    expect(CH.goalsSetTaskStatus).toBe('goals:set-task-status')
    expect(CH.goalsLinkTask).toBe('goals:link-task')
    expect(CH.goalsUnlinkTask).toBe('goals:unlink-task')
    expect(CH.goalsChanged).toBe('goals:changed')
  })

  it('names the memory channels domain:action', () => {
    expect(CH.memoryList).toBe('memory:list')
    expect(CH.memoryGet).toBe('memory:get')
    expect(CH.memoryCreate).toBe('memory:create')
    expect(CH.memoryEdit).toBe('memory:edit')
    expect(CH.memorySetState).toBe('memory:set-state')
    expect(CH.memorySetPinned).toBe('memory:set-pinned')
    expect(CH.memoryDelete).toBe('memory:delete')
    expect(CH.memoryRestore).toBe('memory:restore')
    expect(CH.memoryActivity).toBe('memory:activity')
    expect(CH.memoryChanged).toBe('memory:changed')
  })

  it('names the programmatic-API channels domain:action', () => {
    expect(CH.launchRequested).toBe('launch:requested')
    expect(CH.apiTokenGet).toBe('api:token-get')
    expect(CH.apiTokenRegenerate).toBe('api:token-regenerate')
  })

  it('names the theme channels domain:action', () => {
    expect(CH.themesList).toBe('themes:list')
    expect(CH.themeReload).toBe('theme:reload')
    expect(CH.themesOpenFolder).toBe('themes:open-folder')
    expect(CH.themeApplied).toBe('theme:applied')
  })
})
