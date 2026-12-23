// The folder list and the changes that touch only folders. Notes moving between
// folders is the app's business, because that writes notes.
import { useCallback, useRef, useState } from 'react'
import { cleanFolderName, folderById, newFolder } from '../lib/folders.js'
import { listFolders, saveFolder } from '../lib/store.js'

export function useFolders(onError) {
  const [folders, setFolders] = useState([])
  // Creating a folder and moving a note into it happen in one tap, so the second
  // step reads the list from here rather than from the previous render.
  const foldersRef = useRef(folders)
  const setFoldersNow = useCallback((updater) => {
    foldersRef.current = updater(foldersRef.current)
    setFolders(foldersRef.current)
  }, [])
  const loadFolders = useCallback(async () => {
    const saved = await listFolders()
    if (saved) setFoldersNow(() => saved)
  }, [setFoldersNow])

  const putFolder = useCallback((folder) => {
    setFoldersNow((prev) => [...prev.filter((f) => f.id !== folder.id), folder])
    saveFolder(folder).catch(onError)
  }, [onError, setFoldersNow])
  // Returns the new folder's id at once so a note can move there in the same tap.
  const createFolder = useCallback((name, parent = null) => {
    if (!cleanFolderName(name)) return null
    const folder = newFolder(name, parent)
    putFolder(folder)
    return folder.id
  }, [putFolder])
  const renameFolder = useCallback((id, name) => {
    const folder = folderById(foldersRef.current, id)
    const next = cleanFolderName(name)
    if (folder && next && next !== folder.name) putFolder({ ...folder, name: next })
  }, [putFolder])
  // Moving a note into a folder is what makes the folder "recent".
  const markFolderUsed = useCallback((id) => {
    const folder = folderById(foldersRef.current, id)
    if (folder) putFolder({ ...folder, usedAt: new Date().toISOString() })
  }, [putFolder])

  return { folders, foldersRef, setFoldersNow, loadFolders, createFolder, renameFolder, markFolderUsed }
}
