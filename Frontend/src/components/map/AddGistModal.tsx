'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

interface AddGistModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddGist: (content: string) => void;
}

export default function AddGistModal({
  isOpen,
  onClose,
  onAddGist,
}: AddGistModalProps) {
  const [content, setContent] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const submitTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cancel any pending submit when the component unmounts.
  useEffect(() => {
    return () => {
      if (submitTimeout.current) clearTimeout(submitTimeout.current);
    };
  }, []);

  // Move focus into the dialog when it opens and restore it on close.
  useEffect(() => {
    if (!isOpen) return;

    previouslyFocused.current = document.activeElement as HTMLElement | null;
    textareaRef.current?.focus();

    return () => {
      previouslyFocused.current?.focus();
    };
  }, [isOpen]);

  // Close the dialog on Escape.
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isLoading) {
        event.preventDefault();
        onClose();
        return;
      }

      // Keep Tab / Shift+Tab inside the dialog.
      if (event.key === 'Tab') {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          'textarea, button:not([disabled])'
        );
        if (!focusable || focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!dialogRef.current?.contains(active)) {
          event.preventDefault();
          first.focus();
        } else if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isLoading, onClose]);

  const handleSubmit = () => {
    if (!content.trim()) return;

    setIsLoading(true);
    submitTimeout.current = setTimeout(() => {
      submitTimeout.current = null;
      onAddGist(content);
      setContent('');
      setIsLoading(false);
      onClose();
    }, 2000);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 z-[1000] flex items-end justify-center bg-black/60"
          onClick={isLoading ? undefined : onClose}
        >
          <motion.div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-gist-title"
            initial={{ y: '100%' }}
            animate={{ y: '0%' }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            className="w-full max-w-lg p-6 bg-white dark:bg-gray-800 rounded-t-2xl shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="add-gist-title"
              className="text-xl font-bold mb-4 text-gray-900 dark:text-white"
            >
              Pin a New Gist
            </h2>
            <label htmlFor="gist-content" className="sr-only">
              Gist content
            </label>
            <textarea
              id="gist-content"
              ref={textareaRef}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="What's the gist? (max 280 characters)"
              maxLength={280}
              aria-describedby="gist-content-count"
              className="w-full p-3 border rounded-lg h-28 bg-gray-50 dark:bg-gray-700 dark:text-white dark:border-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p
              id="gist-content-count"
              className="mt-1 text-right text-sm text-gray-500 dark:text-gray-400"
            >
              {content.length}/280
            </p>
            <button
              onClick={handleSubmit}
              disabled={isLoading}
              className="w-full mt-4 px-6 py-3 text-lg font-semibold text-white  rounded-lg   bg-gradient-to-r from-purple-600 via-blue-600 to-pink-400 
                            bg-[size:200%_auto] 
                            hover:bg-[position:100%_center] 
                    transition-all duration-500 ease-in-out disabled:bg-blue-400 disabled:cursor-not-allowed"
            >
              {isLoading ? 'Pinning...' : 'Pin Gist'}
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
