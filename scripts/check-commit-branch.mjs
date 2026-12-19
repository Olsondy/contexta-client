#!/usr/bin/env node
// Feature work happens on a branch in `.worktree/<branch>`, never directly on main.
import { execFileSync } from 'node:child_process'
import process from 'node:process'

const branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim()
if (branch === 'main') {
  console.error('Do not commit on main. Create a branch from the latest main in its own worktree:')
  console.error('  git worktree add .worktree/<branch> -b <branch> origin/main')
  process.exit(1)
}
