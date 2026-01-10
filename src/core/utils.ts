/**
 * HIVE 2.0 Utilities
 *
 * Helper functions for tag extraction, trigger phrase generation, and other utilities.
 */

import { v4 as uuidv4 } from 'uuid';

/**
 * Generate a unique entity ID
 */
export function generateId(): string {
  return uuidv4();
}

/**
 * Get current ISO timestamp
 */
export function now(): string {
  return new Date().toISOString();
}

/**
 * Extract tags from content
 * Used during demotion to make T3/T4 content retrievable
 */
export function extractTags(content: string, name: string): string[] {
  const tags = new Set<string>();

  // Add name-based tags
  const nameWords = name.toLowerCase().split(/\s+/);
  nameWords.forEach(word => {
    if (word.length > 2) tags.add(word);
  });

  // Extract significant words from content (basic approach)
  const words = content.toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word.length > 3);

  // Count word frequency
  const wordCounts = new Map<string, number>();
  words.forEach(word => {
    if (!isStopWord(word)) {
      wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
    }
  });

  // Take top words by frequency
  const sortedWords = [...wordCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([word]) => word);

  sortedWords.forEach(word => tags.add(word));

  // Extract proper nouns (capitalized words)
  const properNouns = content.match(/\b[A-Z][a-z]+\b/g) || [];
  properNouns.forEach(noun => {
    if (!isStopWord(noun.toLowerCase())) {
      tags.add(noun.toLowerCase());
    }
  });

  return [...tags].slice(0, 30);
}

/**
 * Generate trigger phrases from content
 * These are phrases that should surface this entity during recall
 */
export function generateTriggerPhrases(content: string, name: string): string[] {
  const phrases = new Set<string>();

  // Add name as a trigger
  phrases.add(name.toLowerCase());

  // Extract quoted phrases
  const quoted = content.match(/"[^"]+"/g) || [];
  quoted.forEach(phrase => {
    const cleaned = phrase.replace(/"/g, '').toLowerCase();
    if (cleaned.length > 3 && cleaned.length < 50) {
      phrases.add(cleaned);
    }
  });

  // Extract potential key phrases (simple n-grams around significant words)
  const sentences = content.split(/[.!?]+/).filter(s => s.trim().length > 0);
  sentences.forEach(sentence => {
    const words = sentence.trim().toLowerCase().split(/\s+/);
    // 2-4 word phrases from start of sentences
    if (words.length >= 2) {
      phrases.add(words.slice(0, Math.min(4, words.length)).join(' '));
    }
  });

  // Extract phrases around emotional/important markers
  const markers = ['important', 'remember', 'always', 'never', 'critical', 'key', 'note'];
  markers.forEach(marker => {
    const regex = new RegExp(`${marker}[:\\s]+([^.!?]+)`, 'gi');
    const matches = content.matchAll(regex);
    for (const match of matches) {
      if (match[1]) {
        const phrase = match[1].trim().toLowerCase().slice(0, 50);
        if (phrase.length > 3) phrases.add(phrase);
      }
    }
  });

  return [...phrases].slice(0, 15);
}

/**
 * Check if a word is a stop word (common words that don't carry meaning)
 */
function isStopWord(word: string): boolean {
  const stopWords = new Set([
    'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for',
    'of', 'with', 'by', 'from', 'up', 'about', 'into', 'through', 'during',
    'before', 'after', 'above', 'below', 'between', 'under', 'again',
    'further', 'then', 'once', 'here', 'there', 'when', 'where', 'why',
    'how', 'all', 'each', 'few', 'more', 'most', 'other', 'some', 'such',
    'only', 'own', 'same', 'than', 'too', 'very', 'just', 'can', 'will',
    'should', 'now', 'also', 'like', 'even', 'because', 'any', 'been',
    'being', 'both', 'could', 'did', 'does', 'doing', 'down', 'had', 'has',
    'have', 'having', 'her', 'him', 'his', 'its', 'let', 'may', 'nor',
    'off', 'our', 'out', 'over', 'she', 'them', 'they', 'this', 'those',
    'was', 'were', 'what', 'which', 'while', 'who', 'whom', 'would', 'you',
    'your', 'that', 'these', 'it', 'is', 'are', 'be', 'as', 'if', 'not',
    'he', 'we', 'my', 'me', 'so', 'no', 'yes', 'get', 'got', 'one', 'two'
  ]);
  return stopWords.has(word.toLowerCase());
}

/**
 * Calculate simple text similarity (for search ranking)
 */
export function textSimilarity(text: string, query: string): number {
  const textLower = text.toLowerCase();
  const queryLower = query.toLowerCase();

  // Exact match gets highest score
  if (textLower.includes(queryLower)) {
    return 1.0;
  }

  // Word-level matching
  const queryWords = queryLower.split(/\s+/).filter(w => w.length > 2);
  const textWords = new Set(textLower.split(/\s+/));

  let matchCount = 0;
  for (const word of queryWords) {
    if (textWords.has(word)) {
      matchCount++;
    } else {
      // Partial match
      for (const textWord of textWords) {
        if (textWord.includes(word) || word.includes(textWord)) {
          matchCount += 0.5;
          break;
        }
      }
    }
  }

  return queryWords.length > 0 ? matchCount / queryWords.length : 0;
}

/**
 * Generate a confirmation token
 */
export function generateConfirmationToken(): string {
  return `confirm-${uuidv4().slice(0, 8)}`;
}

/**
 * Check if a confirmation token has expired (15 minutes)
 */
export function isTokenExpired(expiresAt: string): boolean {
  return new Date(expiresAt) < new Date();
}

/**
 * Create an expiration timestamp (15 minutes from now)
 */
export function createExpiration(): string {
  const expires = new Date();
  expires.setMinutes(expires.getMinutes() + 15);
  return expires.toISOString();
}

/**
 * Deep clone an object
 */
export function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * Validate entity ID format
 */
export function isValidId(id: string): boolean {
  return /^[a-f0-9-]{36}$/.test(id);
}
