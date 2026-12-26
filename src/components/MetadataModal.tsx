import { useState, useRef } from 'react';
import { X, ImagePlus, FileText } from 'lucide-react';
import type { AudioTrack } from '../types/media';
import { formatPlayCount } from '../utils/playCount';
import { ArtworkImage } from './ArtworkImage';

interface MetadataModalProps {
  track: AudioTrack;
  onSave: (updated: Partial<AudioTrack>) => void;
  onClose: () => void;
}

export function MetadataModal({ track, onSave, onClose }: MetadataModalProps) {
  const [title, setTitle] = useState(track.title);
  const [artist, setArtist] = useState(track.artist);
  const [album, setAlbum] = useState(track.album);
  const [genre, setGenre] = useState(track.genre);
  const [year, setYear] = useState(track.year ? String(track.year) : '');
  const [lyrics, setLyrics] = useState(track.lyrics ?? '');
  const [artworkUrl, setArtworkUrl] = useState(track.artworkUrl ?? '');
  const [error, setError] = useState('');

  const artInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);

  const handleArtUpload = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose a valid image file for album artwork.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setArtworkUrl(reader.result);
        setError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleLyricsUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLyrics(reader.result);
        setError('');
      }
    };
    reader.readAsText(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Track title cannot be empty.');
      return;
    }
    const parsedYear = year.trim() ? Number.parseInt(year.trim(), 10) : undefined;
    const unchanged = trimmedTitle === track.title;
    onSave({
      ...(unchanged ? {} : { customTitle: trimmedTitle, title: trimmedTitle }),
      artist: artist.trim() || 'Unknown Artist',
      album: album.trim() || 'Local Album',
      genre: genre.trim() || 'Unknown Genre',
      year: parsedYear && Number.isFinite(parsedYear) ? parsedYear : undefined,
      lyrics: lyrics.trim() ? lyrics : undefined,
      artworkUrl: artworkUrl || undefined,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit track metadata"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl vybe-surface border vybe-border shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b vybe-border sticky top-0 vybe-surface">
          <h2 className="text-lg font-bold text-[var(--vybe-text)]">Edit Track Details</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close metadata editor"
            className="p-2 rounded-full text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-elevated)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center gap-4">
            <ArtworkImage
              src={artworkUrl}
              alt={album}
              fallbackTitle={title}
              className="w-20 h-20 rounded-xl shrink-0"
            />
            <div className="space-y-1.5 min-w-0 flex-1">
              <p className="text-xs text-[var(--vybe-text-secondary)] truncate" title={track.fileName}>
                File: <span className="text-[var(--vybe-text)] font-medium">{track.fileName}</span> ({track.format})
              </p>
              {track.id3Title && (
                <p className="text-[11px] text-[var(--vybe-text-muted)] truncate" title={track.id3Title}>
                  ID3 Title: {track.id3Title}
                </p>
              )}
              <p className="text-[11px] text-[var(--vybe-text-muted)] font-mono-num" data-testid="metadata-play-stats">
                {formatPlayCount(track.playCount ?? 0)}
                {track.lastPlayedAt
                  ? ` · Last played ${new Date(track.lastPlayedAt).toLocaleDateString()}`
                  : ''}
              </p>
              <button
                type="button"
                onClick={() => artInputRef.current?.click()}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-[var(--vybe-surface-elevated)] hover:bg-[var(--vybe-surface-hover)] text-[var(--vybe-text)]"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>Replace artwork</span>
              </button>
              <input
                ref={artInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleArtUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] border vybe-border focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">Artist</span>
              <input
                type="text"
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] border vybe-border focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">Album</span>
              <input
                type="text"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] border vybe-border focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">Genre</span>
                <input
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] border vybe-border focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">Year</span>
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg text-sm bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] border vybe-border focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
                />
              </label>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--vybe-text-secondary)]">
                Local Lyrics (.LRC or plain text)
              </span>
              <button
                type="button"
                onClick={() => lrcInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--vybe-accent)] hover:underline"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Load .lrc / .txt</span>
              </button>
              <input
                ref={lrcInputRef}
                type="file"
                accept=".lrc,.txt,text/plain"
                className="hidden"
                onChange={(e) => {
                  handleLyricsUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
            <textarea
              rows={5}
              value={lyrics}
              onChange={(e) => setLyrics(e.target.value)}
              placeholder="[00:00.00] Paste synced LRC timestamps or plain lyrics..."
              className="w-full px-3 py-2 rounded-lg text-xs font-mono-num bg-[var(--vybe-surface-elevated)] text-[var(--vybe-text)] border vybe-border focus:outline-none focus:ring-2 focus:ring-[var(--vybe-accent)]"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-[var(--vybe-text-secondary)] hover:text-[var(--vybe-text)] hover:bg-[var(--vybe-surface-elevated)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-sm font-semibold transition-transform active:scale-[0.98]"
              style={{
                backgroundColor: 'var(--vybe-accent)',
                color: 'var(--vybe-accent-fg)',
              }}
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
