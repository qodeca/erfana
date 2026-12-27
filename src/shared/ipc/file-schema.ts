// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2025-2026 Qodeca sp. z o.o.
/**
 * File IPC schemas – the shapes of a project-tree node and of a file's stats,
 * and the object payloads of the `file:*` invoke channels.
 *
 * These lived twice (`src/preload/index.ts` and `FileService.ts`) and the
 * renderer imported the preload copy. They live here so main, preload and
 * renderer share one definition without the renderer reaching into main.
 */
import { z } from 'zod'
import type { ProjectChanged, ProjectSessionInfo } from './schema'
import type { ImageReadRequest, ImageReadResponse } from './file-image-schema'
import type {
  ExternalFileCopyRequest,
  ExternalFileCopyResponse,
  ExternalFileMoveBatchRequest,
  ExternalFileMoveBatchResponse,
  ExternalFileMoveRequest,
  ExternalFileMoveResponse,
  ExternalFileValidateRequest,
  ExternalFileValidateResponse
} from './external-file-schema'

export const FileNodeSchema = z.object({
  name: z.string(),
  path: z.string(),
  type: z.enum(['file', 'directory']),
  // Recursive through a getter (zod 4), so the inferred type stays exact.
  get children() {
    return z.array(FileNodeSchema).optional()
  },
  extension: z.string().optional(),
  isSymlink: z.boolean().optional(),
  /**
   * A folder the walk did not read, and why. Its `children` is empty, not its
   * contents – the tree asks for them (`file:readDirectory` of this path,
   * `shallow`) when the folder is expanded. Absent on every folder that was read.
   *
   * - `ignored`: on `watcher.ignoreList` (`dist`, `.venv`, ...). Its files are
   *   left out of the tree by design.
   * - `capped`: a walk bound left it unread – the walk's entry cap, a shallow
   *   read, or the walk's bound on folder links entered. The tree is
   *   incomplete there, so a lookup by name must not take one match as certain.
   * - `linked`: a folder link whose real folder the walk already entered
   *   through another path. Its files are in the tree under that path, so the
   *   tree is not incomplete because of it.
   */
  lazy: z.enum(['ignored', 'capped', 'linked']).optional()
})

export type FileNode = z.infer<typeof FileNodeSchema>

/** Why a folder row was left unread (see `FileNode.lazy`). */
export type LazyKind = NonNullable<FileNode['lazy']>

export const FileStatsSchema = z.object({
  size: z.number(),
  modified: z.date(),
  created: z.date()
})

export type FileStats = z.infer<typeof FileStatsSchema>

/**
 * Wire shapes of the `file:*` invoke channels. Each channel that takes
 * arguments takes ONE object, validated strictly in the main process: a key
 * that is not listed is refused, not ignored. Path values are only checked to be
 * strings here; where a path may lead is decided in the main process against the
 * open project.
 */

/** Longest entry name accepted; matches the filename check in the main process. */
export const ENTRY_NAME_MAX_CHARS = 255

const pathField = (message: string) => z.string({ error: message })

/**
 * A file or folder name (not a path). Rejected rather than stripped when it
 * holds a separator or NUL, so the name the user typed is the one that is used.
 */
const entryNameField = (message: string) =>
  z
    .string({ error: message })
    .min(1, message)
    .max(ENTRY_NAME_MAX_CHARS, message)
    .refine((name) => !name.includes('/') && !name.includes('\\') && !name.includes('\0'), message)
    // `.` and `..` name a folder, not an entry inside one; names Win32 would trim to them
    // (`.. `, `...`) are refused in the main process, where the platform is known
    .refine((name) => name !== '.' && name !== '..', message)

/** The one-element tuple a handler registers for a channel that takes a single object. */
export const payloadArgs = <T extends z.ZodType>(request: T) => z.tuple([request])

/**
 * `file:readDirectory`. `generation` is the project session generation the load
 * belongs to: the read is refused with `PROJECT_CHANGED` when the session has moved on.
 */
export const ReadDirectoryRequestSchema = z.strictObject({
  dirPath: pathField('Invalid directory path'),
  /** One level only: every sub-folder comes back lazy. How the tree expands a lazy folder. */
  shallow: z.literal(true).optional(),
  generation: z.number().int().optional()
})
export type ReadDirectoryRequest = z.infer<typeof ReadDirectoryRequestSchema>

/**
 * `file:findByName`: files of one name below `dirPath` (the project root), for
 * a terminal link the incomplete tree cannot resolve. Bounded in main.
 */
export const FindByNameRequestSchema = z.strictObject({
  dirPath: pathField('Invalid directory path'),
  name: entryNameField('Invalid name')
})
export type FindByNameRequest = z.infer<typeof FindByNameRequestSchema>

/** What `file:findByName` answers: `truncated` when a bound stopped the search early. */
export interface FindByNameResponse {
  paths: string[]
  truncated: boolean
}

/** `file:readFile`, `file:getStats`, `file:exists`, `file:revealInFileManager` */
export const PathRequestSchema = z.strictObject({ filePath: pathField('Invalid file path') })
export type PathRequest = z.infer<typeof PathRequestSchema>

/**
 * `file:deleteFile`, `file:deleteFolder` (#486). The item goes to the Recycle
 * Bin / Trash. Only a literal `permanent: true` – sent after the person accepted
 * a second prompt that says so – removes it for good.
 */
export const DeleteEntryRequestSchema = z.strictObject({
  filePath: pathField('Invalid file path'),
  permanent: z.literal(true, { error: 'Invalid permanent flag' }).optional()
})
export type DeleteEntryRequest = z.infer<typeof DeleteEntryRequestSchema>

/** What a delete answers when the item is free but the trash refused it. Nothing was removed. */
export const TRASH_UNAVAILABLE = 'TRASH_UNAVAILABLE'

/**
 * What a delete answers when the item is in use, locked or protected (another
 * program, a terminal's working folder, a missing permission). Nothing was
 * removed, and a permanent delete is never offered for it.
 */
export const IN_USE = 'IN_USE'

/**
 * What `file:deleteFile` / `file:deleteFolder` answer. `trashed` says where the
 * item went. `TRASH_UNAVAILABLE` means it is still on disk and the renderer may
 * ask to delete it permanently; `IN_USE` means it is still on disk and the
 * person must close what holds it first. Any other failure rejects – an item
 * that is no longer there rejects with `ENOENT`.
 */
export const DeleteEntryResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true), trashed: z.boolean() }),
  z.strictObject({ ok: z.literal(false), code: z.enum([TRASH_UNAVAILABLE, IN_USE]) })
])
export type DeleteEntryResult = z.infer<typeof DeleteEntryResultSchema>

/**
 * `file:writeFile`. `createParentDirs` is the explicit "Save to restore it" of a
 * tab whose folder is gone; only a literal `true` turns it on. `generation` is
 * the project session generation the file was opened under: the write is
 * refused when the session has moved on.
 */
export const WriteFileRequestSchema = z.strictObject({
  filePath: pathField('Invalid file path'),
  content: z.string({ error: 'Invalid file content' }),
  createParentDirs: z.literal(true).optional(),
  generation: z.number().int().optional()
})
export type WriteFileRequest = z.infer<typeof WriteFileRequestSchema>

/** `file:createFile`, `file:createFolder` */
export const CreateEntryRequestSchema = z.strictObject({
  dirPath: pathField('Invalid directory path'),
  name: entryNameField('Invalid name')
})
export type CreateEntryRequest = z.infer<typeof CreateEntryRequestSchema>

/** `file:rename` */
export const RenameRequestSchema = z.strictObject({
  oldPath: pathField('Invalid path'),
  newName: entryNameField('Invalid name')
})
export type RenameRequest = z.infer<typeof RenameRequestSchema>

/** `file:moveItem` */
export const MoveItemRequestSchema = z.strictObject({
  sourcePath: pathField('Invalid source path'),
  targetParentPath: pathField('Invalid target path'),
  newName: entryNameField('Invalid new name').optional(),
  replaceExisting: z.boolean({ error: 'Invalid replaceExisting flag' }).optional()
})
export type MoveItemRequest = z.infer<typeof MoveItemRequestSchema>

/** `file:copyItem` */
export const CopyItemRequestSchema = z.strictObject({
  sourcePath: pathField('Invalid source path'),
  targetParentPath: pathField('Invalid target path'),
  newName: entryNameField('Invalid new name').optional()
})
export type CopyItemRequest = z.infer<typeof CopyItemRequestSchema>

/** `file:checkConflict` */
export const CheckConflictRequestSchema = z.strictObject({
  targetParentPath: pathField('Invalid target path'),
  itemName: z.string({ error: 'Invalid item name' }).min(1, 'Invalid item name')
})
export type CheckConflictRequest = z.infer<typeof CheckConflictRequestSchema>

/** `file:openProjectByPath` */
export const OpenProjectByPathRequestSchema = z.strictObject({
  projectPath: z
    .string({ error: 'Invalid project path: must be a non-empty string' })
    .trim()
    .min(1, 'Invalid project path: path is empty after trimming')
})
export type OpenProjectByPathRequest = z.infer<typeof OpenProjectByPathRequestSchema>

/** `file:validatePath` */
export const ValidatePathRequestSchema = z.strictObject({
  filePath: z
    .string({ error: 'Invalid file path' })
    .min(1, 'Invalid file path')
    .transform((value) => value.trim())
    .pipe(z.string().min(1, 'Empty file path'))
})
export type ValidatePathRequest = z.infer<typeof ValidatePathRequestSchema>

/** `file:useFromTerminal`: a file named in the terminal, inside the project or not. */
export const UseFromTerminalRequestSchema = z.strictObject({
  filePath: z.string({ error: 'Invalid file path' }).min(1, 'Invalid file path'),
  action: z.enum(['open', 'reveal'])
})
export type UseFromTerminalRequest = z.infer<typeof UseFromTerminalRequestSchema>

/**
 * `done`: for `open`, the file may now be read, saved and watched. `folder`: a
 * folder can be revealed, not opened. `denied`: the operating system does not
 * let Erfana reach it. `system`: it lies in a system folder. `no-project`: a
 * file opens only in an open project. `network`: a Windows network path outside
 * the project. `refused`: any other reason (an invalid path, a device, an
 * untrusted sender).
 */
export interface UseFromTerminalResult {
  status: 'done' | 'cancelled' | 'missing' | 'folder' | 'denied' | 'system' | 'no-project' | 'network' | 'refused'
  /** The opened name is a link to this file outside the project; text to show, not a path to use. */
  linkTo?: string
}

/**
 * `file:closeProject`. A renderer that closes because it saw the folder
 * disappear sends the generation it last saw; the whole payload may be left out.
 */
export const CloseProjectRequestSchema = z.strictObject({
  expectedGeneration: z.number().int().optional()
})
export type CloseProjectRequest = z.infer<typeof CloseProjectRequestSchema>

/** What `file:moveItem` and `file:copyItem` answer: where the item landed. */
export interface FileTransferResult {
  path: string
  isSymlink?: boolean
}

/** What `file:validatePath` answers. */
export interface ValidatePathResult {
  exists: boolean
  absolutePath?: string
  isFile?: boolean
  error?: string
}

/**
 * Shared contract for the preload `file` bridge.
 *
 * Implemented by `window.api.file` (preload, `fileBridge.ts`) and consumed by
 * the renderer file gateway. One definition keeps the preload, its typing and
 * the renderer's view of it from drifting. Every method that takes arguments
 * takes one request object.
 */
export interface FileBridge {
  /** Native folder picker, then open. `null` when the user cancels. */
  openProject(): Promise<string | null>
  openProjectByPath(request: OpenProjectByPathRequest): Promise<string>
  getSession(): Promise<ProjectSessionInfo | null>
  readDirectory(request: ReadDirectoryRequest): Promise<FileNode[]>
  /** Files of one name below the project root, bounded (terminal links on an incomplete tree). */
  findByName(request: FindByNameRequest): Promise<FindByNameResponse>
  readFile(request: PathRequest): Promise<string>
  /**
   * `createParentDirs`: the explicit "Save to restore it" of a tab whose folder is gone.
   * `generation`: the project session generation the file was opened under; the write
   * is refused with `PROJECT_CHANGED` when the open project is a newer one.
   */
  writeFile(request: WriteFileRequest): Promise<boolean>
  getStats(request: PathRequest): Promise<FileStats>
  exists(request: PathRequest): Promise<boolean>
  getProjectPath(): Promise<string | null>
  createFile(request: CreateEntryRequest): Promise<string>
  createFolder(request: CreateEntryRequest): Promise<string>
  /** To the Recycle Bin / Trash unless `permanent` (#486); see {@link DeleteEntryResult}. */
  deleteFile(request: DeleteEntryRequest): Promise<DeleteEntryResult>
  deleteFolder(request: DeleteEntryRequest): Promise<DeleteEntryResult>
  rename(request: RenameRequest): Promise<string>
  revealInFileManager(request: PathRequest): Promise<string>
  moveItem(request: MoveItemRequest): Promise<FileTransferResult>
  copyItem(request: CopyItemRequest): Promise<FileTransferResult>
  checkConflict(request: CheckConflictRequest): Promise<boolean>
  validatePath(request: ValidatePathRequest): Promise<ValidatePathResult>
  /** Open or reveal a file named in the terminal; main warns before the first one outside the project. */
  useFromTerminal(request: UseFromTerminalRequest): Promise<UseFromTerminalResult>
  /**
   * Read an image, or learn it has not changed since `knownVersion`
   * @see Issue #70 - preview tabs show stale content when the file changes
   */
  readImage(request: ImageReadRequest): Promise<ImageReadResponse>
  /** Validate an external file for drop into the project. */
  validateExternal(request: ExternalFileValidateRequest): Promise<ExternalFileValidateResponse>
  /** Copy an external file into the open project. */
  copyFromExternal(request: ExternalFileCopyRequest): Promise<ExternalFileCopyResponse>
  /** Move an external file into the open project (one confirmation box). */
  moveFromExternal(request: ExternalFileMoveRequest): Promise<ExternalFileMoveResponse>
  /**
   * Move several external files into the open project. One request, so one
   * confirmation box names them all (larger batches get one box per ten files).
   */
  moveBatchFromExternal(request: ExternalFileMoveBatchRequest): Promise<ExternalFileMoveBatchResponse>
  /** Native file picker for external files; `null` when cancelled. */
  selectExternalFiles(): Promise<{ paths: string[] } | null>
  /** Subscribe to project open/close; returns the unsubscribe function. */
  onProjectChanged(callback: (data: ProjectChanged) => void): () => void
  /** Subscribe to File > Open project / Change project; returns the unsubscribe function. */
  onOpenProjectCommand(callback: () => void): () => void
  /** `expectedGeneration`: close only if the project session is still at it */
  closeProject(request?: CloseProjectRequest): Promise<boolean>
}
