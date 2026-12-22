import { Fragment, useId } from 'react';

const EMOJI_LABELS = {
  '💚': 'Green heart',
  '❤️': 'Red heart',
  '❤': 'Red heart',
  '💔': 'Broken heart',
  '😂': 'Face with tears of joy',
  '😮': 'Face with open mouth',
  '😢': 'Crying face',
  '😭': 'Loudly crying face',
  '😡': 'Pouting face',
  '👍': 'Thumbs up',
  '😊': 'Smiling face',
  '😁': 'Beaming face',
  '😄': 'Grinning face',
  '😅': 'Grinning face with sweat',
  '😍': 'Heart eyes',
  '😎': 'Smiling face with sunglasses',
  '🥺': 'Pleading face',
  '🤔': 'Thinking face',
  '🔥': 'Fire',
  '✨': 'Sparkles',
};

function normalizeEmojiKey(emoji) {
  if (emoji === '❤') return '❤️';
  return emoji;
}

const SUPPORTED_KEYS = Object.keys(EMOJI_LABELS);

// Sort longer sequences first so multi-codepoint emojis (like ❤️ with U+FE0F) match before ❤
const EMOJI_REGEX = new RegExp(
  `(${SUPPORTED_KEYS.slice()
    .sort((a, b) => b.length - a.length)
    .map((e) => e.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})`,
  'gu'
);

/**
 * Original glossy 3D iOS-inspired inline SVG emoji component.
 * Renders crisp, plump 3D-shaded emojis identically across Android, Windows, macOS, and iOS
 * with zero external font or image downloads.
 */
export function GlossyEmoji({ emoji, size = 22, className = '', decorative = false }) {
  const uid = useId().replace(/:/g, '');
  const key = normalizeEmojiKey(emoji);
  const label = EMOJI_LABELS[key];

  if (!label) {
    return (
      <span className={className} style={{ fontSize: size, lineHeight: 1 }}>
        {emoji}
      </span>
    );
  }

  const gFace = `${uid}-face`;
  const gShine = `${uid}-shine`;
  const gMain = `${uid}-main`;
  const gSub = `${uid}-sub`;
  const gTear = `${uid}-tear`;

  const svgProps = {
    width: size,
    height: size,
    viewBox: '0 0 36 36',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className: `inline-block shrink-0 select-none ${className}`.trim(),
    ...(decorative ? { 'aria-hidden': true } : { role: 'img', 'aria-label': label }),
  };

  // Glossy 3D sphere base used by yellow smiley faces
  const YellowSphere = () => (
    <>
      <defs>
        <radialGradient id={gFace} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFF08A" />
          <stop offset="48%" stopColor="#FFD23F" />
          <stop offset="85%" stopColor="#F5A623" />
          <stop offset="100%" stopColor="#DE7E0E" />
        </radialGradient>
        <radialGradient id={gShine} cx="50%" cy="22%" r="55%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.62" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="18" cy="18" r="16" fill={`url(#${gFace})`} />
      <ellipse cx="18" cy="10.2" rx="11.2" ry="6.2" fill={`url(#${gShine})`} />
    </>
  );

  switch (key) {
    case '💚':
      return (
        <svg {...svgProps}>
          <defs>
            <radialGradient id={gMain} cx="32%" cy="26%" r="76%">
              <stop offset="0%" stopColor="#8BFFB5" />
              <stop offset="32%" stopColor="#34D972" />
              <stop offset="72%" stopColor="#16A34A" />
              <stop offset="100%" stopColor="#0C6B32" />
            </radialGradient>
            <linearGradient id={gShine} x1="0%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M18 32.2C16.8 32.2 3.2 23.2 3.2 12.8C3.2 7.4 7.3 3.6 12.1 3.6C15.1 3.6 17.1 5.2 18 6.8C18.9 5.2 20.9 3.6 23.9 3.6C28.7 3.6 32.8 7.4 32.8 12.8C32.8 23.2 19.2 32.2 18 32.2Z"
            fill={`url(#${gMain})`}
          />
          <ellipse
            cx="11.5"
            cy="10.2"
            rx="4.6"
            ry="2.8"
            transform="rotate(-24 11.5 10.2)"
            fill={`url(#${gShine})`}
          />
          <ellipse
            cx="24.5"
            cy="9.8"
            rx="3.4"
            ry="2"
            transform="rotate(20 24.5 9.8)"
            fill="#FFFFFF"
            fillOpacity="0.28"
          />
        </svg>
      );

    case '❤️':
      return (
        <svg {...svgProps}>
          <defs>
            <radialGradient id={gMain} cx="32%" cy="26%" r="76%">
              <stop offset="0%" stopColor="#FF8FA3" />
              <stop offset="32%" stopColor="#FF3B5C" />
              <stop offset="75%" stopColor="#DC143C" />
              <stop offset="100%" stopColor="#8F0A24" />
            </radialGradient>
            <linearGradient id={gShine} x1="0%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.62" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M18 32.2C16.8 32.2 3.2 23.2 3.2 12.8C3.2 7.4 7.3 3.6 12.1 3.6C15.1 3.6 17.1 5.2 18 6.8C18.9 5.2 20.9 3.6 23.9 3.6C28.7 3.6 32.8 7.4 32.8 12.8C32.8 23.2 19.2 32.2 18 32.2Z"
            fill={`url(#${gMain})`}
          />
          <ellipse
            cx="11.5"
            cy="10.2"
            rx="4.6"
            ry="2.8"
            transform="rotate(-24 11.5 10.2)"
            fill={`url(#${gShine})`}
          />
        </svg>
      );

    case '💔':
      return (
        <svg {...svgProps}>
          <defs>
            <radialGradient id={gMain} cx="32%" cy="26%" r="76%">
              <stop offset="0%" stopColor="#FF8FA3" />
              <stop offset="35%" stopColor="#F43F5E" />
              <stop offset="80%" stopColor="#BE123C" />
              <stop offset="100%" stopColor="#881337" />
            </radialGradient>
          </defs>
          <path
            d="M18 32.2C16.8 32.2 3.2 23.2 3.2 12.8C3.2 7.4 7.3 3.6 12.1 3.6C15.1 3.6 17.1 5.2 18 6.8C18.9 5.2 20.9 3.6 23.9 3.6C28.7 3.6 32.8 7.4 32.8 12.8C32.8 23.2 19.2 32.2 18 32.2Z"
            fill={`url(#${gMain})`}
          />
          <path
            d="M18 6.5L15.4 13.5L20.3 17.2L16.2 23.5L19.1 28.5"
            stroke="#58091A"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case '😂':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <defs>
            <linearGradient id={gTear} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#93E5FF" />
              <stop offset="55%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          {/* Expressive raised brows */}
          <path d="M8.5 11.2C10.2 9.4 12.8 9.2 14.5 10.4" stroke="#6B3A09" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M27.5 11.2C25.8 9.4 23.2 9.2 21.5 10.4" stroke="#6B3A09" strokeWidth="1.9" strokeLinecap="round" />
          {/* Happy squinting eyes */}
          <path d="M9.6 15.8C10.9 13.6 13.6 13.6 14.9 15.8" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M21.1 15.8C22.4 13.6 25.1 13.6 26.4 15.8" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          {/* Wide laughing mouth with white teeth & pink tongue */}
          <path d="M9.8 19.8C9.8 19.2 10.3 18.8 11 18.8H25C25.7 18.8 26.2 19.2 26.2 19.8C26.2 25.2 22.6 29.2 18 29.2C13.4 29.2 9.8 25.2 9.8 19.8Z" fill="#591C0B" />
          <path d="M11.3 19.4H24.7C24.5 21.1 23.7 21.8 22.4 21.8H13.6C12.3 21.8 11.5 21.1 11.3 19.4Z" fill="#FFFFFF" />
          <path d="M13.6 26.8C14.7 25.2 16.2 24.5 18 24.5C19.8 24.5 21.3 25.2 22.4 26.8C21.1 28.2 19.6 28.9 18 28.9C16.4 28.9 14.9 28.2 13.6 26.8Z" fill="#F472B6" />
          {/* Glossy 3D joy teardrops */}
          <path d="M9.6 16.7C7 17.5 3.3 19.6 3.5 22.1C3.7 24.1 6.1 24.6 7.9 23.2C9.5 21.9 10.1 18.6 9.6 16.7Z" fill={`url(#${gTear})`} />
          <ellipse cx="5.7" cy="21.2" rx="1.1" ry="0.65" transform="rotate(-30 5.7 21.2)" fill="#FFFFFF" fillOpacity="0.7" />
          <path d="M26.4 16.7C29 17.5 32.7 19.6 32.5 22.1C32.3 24.1 29.9 24.6 28.1 23.2C26.5 21.9 25.9 18.6 26.4 16.7Z" fill={`url(#${gTear})`} />
          <ellipse cx="30.3" cy="21.2" rx="1.1" ry="0.65" transform="rotate(30 30.3 21.2)" fill="#FFFFFF" fillOpacity="0.7" />
        </svg>
      );

    case '😮':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <path d="M9.5 11.4C11 9.6 13.3 9.4 14.8 10.4" stroke="#6B3A09" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M26.5 11.4C25 9.6 22.7 9.4 21.2 10.4" stroke="#6B3A09" strokeWidth="1.8" strokeLinecap="round" />
          <ellipse cx="12.6" cy="16" rx="2.3" ry="2.9" fill="#4A2506" />
          <circle cx="11.9" cy="14.9" r="0.85" fill="#FFFFFF" />
          <ellipse cx="23.4" cy="16" rx="2.3" ry="2.9" fill="#4A2506" />
          <circle cx="22.7" cy="14.9" r="0.85" fill="#FFFFFF" />
          <ellipse cx="18" cy="24.4" rx="4.2" ry="5.1" fill="#591C0B" />
          <ellipse cx="18" cy="27.2" rx="2.5" ry="1.4" fill="#9A3412" fillOpacity="0.65" />
        </svg>
      );

    case '😢':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <defs>
            <linearGradient id={gTear} x1="20%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#BAE6FD" />
              <stop offset="50%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <path d="M9.4 12.2C11.2 11.8 13.1 10.8 14.4 9.5" stroke="#6B3A09" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M26.6 12.2C24.8 11.8 22.9 10.8 21.6 9.5" stroke="#6B3A09" strokeWidth="1.9" strokeLinecap="round" />
          <ellipse cx="12.8" cy="16.4" rx="2.2" ry="2.5" fill="#4A2506" />
          <circle cx="12.1" cy="15.4" r="0.8" fill="#FFFFFF" />
          <ellipse cx="23.2" cy="16.4" rx="2.2" ry="2.5" fill="#4A2506" />
          <circle cx="22.5" cy="15.4" r="0.8" fill="#FFFFFF" />
          <path d="M13.2 26.2C14.7 23.6 21.3 23.6 22.8 26.2" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          {/* Glossy blue teardrop on right cheek */}
          <path d="M25.6 18.8C25.6 18.8 29.2 23.1 29.2 25.4C29.2 27.4 27.6 28.9 25.6 28.9C23.6 28.9 22 27.4 22 25.4C22 23.1 25.6 18.8 25.6 18.8Z" fill={`url(#${gTear})`} />
          <ellipse cx="24.5" cy="24.8" rx="0.9" ry="1.6" transform="rotate(-15 24.5 24.8)" fill="#FFFFFF" fillOpacity="0.65" />
        </svg>
      );

    case '😭':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <defs>
            <linearGradient id={gTear} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#7DD3FC" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          {/* Twin tear streams */}
          <path d="M10.2 17.5H14.8V31.6C13.2 31.1 11.6 30.3 10.2 29.2V17.5Z" fill={`url(#${gTear})`} fillOpacity="0.9" />
          <path d="M21.2 17.5H25.8V29.2C24.4 30.3 22.8 31.1 21.2 31.6V17.5Z" fill={`url(#${gTear})`} fillOpacity="0.9" />
          {/* Closed crying eyes */}
          <path d="M9.6 16.5C11 18.2 13.8 18.2 15.2 16.5" stroke="#532B06" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M20.8 16.5C22.2 18.2 25 18.2 26.4 16.5" stroke="#532B06" strokeWidth="2.2" strokeLinecap="round" />
          {/* Open sobbing mouth */}
          <path d="M13.5 26.8C13.5 23.4 15.4 21.4 18 21.4C20.6 21.4 22.5 23.4 22.5 26.8C22.5 27.6 21.9 28.2 21.1 28.2H14.9C14.1 28.2 13.5 27.6 13.5 26.8Z" fill="#591C0B" />
        </svg>
      );

    case '😡':
      return (
        <svg {...svgProps}>
          <defs>
            <radialGradient id={gFace} cx="35%" cy="28%" r="72%">
              <stop offset="0%" stopColor="#FF8A5B" />
              <stop offset="45%" stopColor="#F04438" />
              <stop offset="85%" stopColor="#C81E1E" />
              <stop offset="100%" stopColor="#881010" />
            </radialGradient>
            <radialGradient id={gShine} cx="50%" cy="20%" r="55%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.48" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="18" cy="18" r="16" fill={`url(#${gFace})`} />
          <ellipse cx="18" cy="10" rx="11" ry="6" fill={`url(#${gShine})`} />
          {/* Sharp angry brows */}
          <path d="M9.2 12.2L15.6 15.4" stroke="#3F0A0A" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M26.8 12.2L20.4 15.4" stroke="#3F0A0A" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="12.8" cy="17.8" r="2.2" fill="#3F0A0A" />
          <circle cx="12.2" cy="17" r="0.7" fill="#FFFFFF" />
          <circle cx="23.2" cy="17.8" r="2.2" fill="#3F0A0A" />
          <circle cx="22.6" cy="17" r="0.7" fill="#FFFFFF" />
          <path d="M12.5 26.4C14.3 23.6 21.7 23.6 23.5 26.4" stroke="#3F0A0A" strokeWidth="2.5" strokeLinecap="round" />
        </svg>
      );

    case '👍':
      return (
        <svg {...svgProps}>
          <defs>
            <radialGradient id={gMain} cx="32%" cy="25%" r="78%">
              <stop offset="0%" stopColor="#FFF08A" />
              <stop offset="46%" stopColor="#FFD23F" />
              <stop offset="84%" stopColor="#F59E0B" />
              <stop offset="100%" stopColor="#C97308" />
            </radialGradient>
            <linearGradient id={gSub} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="100%" stopColor="#D97706" />
            </linearGradient>
          </defs>
          {/* Main palm + raised thumb */}
          <path
            d="M12.2 15.6L15.6 7.4C16.4 5.5 18.6 4.7 20.3 5.5C21.8 6.2 22.3 7.9 21.8 9.8L20.5 14.2H27.2C29.3 14.2 30.8 15.8 30.6 17.8C30.5 18.7 30 19.4 29.3 19.9C30.1 20.5 30.4 21.6 30.1 22.7C29.8 23.6 29.2 24.2 28.4 24.6C28.9 25.3 29 26.3 28.6 27.3C28.1 28.3 27.3 28.9 26.2 29.1C26.4 30.5 25.2 31.8 23.4 31.8H13.5C10.1 31.8 7.5 29.4 7.5 25.9V18.8C7.5 16.9 9.2 15.6 12.2 15.6Z"
            fill={`url(#${gMain})`}
          />
          {/* Soft cuff / wrist edge */}
          <rect x="4.6" y="16.8" width="5.2" height="14.2" rx="2.6" fill={`url(#${gSub})`} />
          {/* Subtle 3D curled-finger creases */}
          <path d="M23.5 19.4H29.1" stroke="#B45309" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M23.2 24.2H28.3" stroke="#B45309" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M22.8 28.6H26.4" stroke="#B45309" strokeOpacity="0.45" strokeWidth="1.4" strokeLinecap="round" />
          {/* Specular thumb shine */}
          <ellipse cx="18.2" cy="9.4" rx="1.4" ry="2.8" transform="rotate(18 18.2 9.4)" fill="#FFFFFF" fillOpacity="0.55" />
        </svg>
      );

    case '😊':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          {/* Rosy cheeks */}
          <ellipse cx="9.6" cy="21" rx="3.4" ry="2.1" fill="#FB7185" fillOpacity="0.48" />
          <ellipse cx="26.4" cy="21" rx="3.4" ry="2.1" fill="#FB7185" fillOpacity="0.48" />
          {/* Smiling eyes */}
          <path d="M9.8 16.4C11.1 14 13.7 14 15 16.4" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M21 16.4C22.3 14 24.9 14 26.2 16.4" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          {/* Gentle warm smile */}
          <path d="M12.2 22C13.8 25.4 22.2 25.4 23.8 22" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );

    case '😁':
    case '😄':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <path d="M9.6 15.2C10.9 12.8 13.7 12.8 15 15.2" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M21 15.2C22.3 12.8 25.1 12.8 26.4 15.2" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M10.2 19.8C10.2 19.2 10.7 18.8 11.4 18.8H24.6C25.3 18.8 25.8 19.2 25.8 19.8C25.8 24.6 22.3 28.4 18 28.4C13.7 28.4 10.2 24.6 10.2 19.8Z" fill="#FFFFFF" stroke="#532B06" strokeWidth="1.5" />
          {key === '😁' && (
            <path d="M11 23.4H25" stroke="#D1D5DB" strokeWidth="1.2" />
          )}
        </svg>
      );

    case '😅':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <defs>
            <linearGradient id={gTear} x1="20%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#BAE6FD" />
              <stop offset="55%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#0284C7" />
            </linearGradient>
          </defs>
          <path d="M9.6 15.4C10.9 13.1 13.7 13.1 15 15.4" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M21 15.4C22.3 13.1 25.1 13.1 26.4 15.4" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M10.4 19.8H25.6C25.6 24.6 22.2 28.2 18 28.2C13.8 28.2 10.4 24.6 10.4 19.8Z" fill="#591C0B" />
          <path d="M11.6 20.2H24.4C24.1 21.7 23.2 22.3 22 22.3H14C12.8 22.3 11.9 21.7 11.6 20.2Z" fill="#FFFFFF" />
          {/* Sweat drop on forehead */}
          <path d="M27.6 5.2C27.6 5.2 31.2 9.5 31.2 11.8C31.2 13.8 29.6 15.3 27.6 15.3C25.6 15.3 24 13.8 24 11.8C24 9.5 27.6 5.2 27.6 5.2Z" fill={`url(#${gTear})`} />
        </svg>
      );

    case '😍':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <path d="M12.2 18.8C11.7 18.8 7.4 15.8 7.4 12.6C7.4 10.8 8.8 9.6 10.3 9.6C11.3 9.6 11.9 10.2 12.2 10.8C12.5 10.2 13.1 9.6 14.1 9.6C15.6 9.6 17 10.8 17 12.6C17 15.8 12.7 18.8 12.2 18.8Z" fill="#EF4444" />
          <path d="M23.8 18.8C23.3 18.8 19 15.8 19 12.6C19 10.8 20.4 9.6 21.9 9.6C22.9 9.6 23.5 10.2 23.8 10.8C24.1 10.2 24.7 9.6 25.7 9.6C27.2 9.6 28.6 10.8 28.6 12.6C28.6 15.8 24.3 18.8 23.8 18.8Z" fill="#EF4444" />
          <path d="M10.5 20.5H25.5C25.5 25.1 22.1 28.6 18 28.6C13.9 28.6 10.5 25.1 10.5 20.5Z" fill="#591C0B" />
          <path d="M14.2 26.6C15.3 25.1 16.5 24.6 18 24.6C19.5 24.6 20.7 25.1 21.8 26.6C20.7 27.8 19.4 28.4 18 28.4C16.6 28.4 15.3 27.8 14.2 26.6Z" fill="#F472B6" />
        </svg>
      );

    case '😎':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <path d="M5.2 13.2H30.8V16.2C30.8 19.1 28.5 20.8 25.3 20.8C22.2 20.8 20 19 19.6 16.2H16.4C16 19 13.8 20.8 10.7 20.8C7.5 20.8 5.2 19.1 5.2 16.2V13.2Z" fill="#18181B" />
          <path d="M7.6 14.6L11.4 14.6L8.4 18.4" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M21.8 14.6L25.6 14.6L22.6 18.4" stroke="#FFFFFF" strokeOpacity="0.35" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M12.6 24.4C14.6 26.8 21.4 26.8 23.4 24.4" stroke="#532B06" strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );

    case '🥺':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <path d="M9.4 11.4C11.3 11.1 13.2 10.1 14.5 8.8" stroke="#6B3A09" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M26.6 11.4C24.7 11.1 22.8 10.1 21.5 8.8" stroke="#6B3A09" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="12.6" cy="17.2" r="3.9" fill="#3B1D05" />
          <circle cx="11.3" cy="15.8" r="1.45" fill="#FFFFFF" />
          <circle cx="14.2" cy="18.6" r="0.7" fill="#FFFFFF" fillOpacity="0.85" />
          <circle cx="23.4" cy="17.2" r="3.9" fill="#3B1D05" />
          <circle cx="22.1" cy="15.8" r="1.45" fill="#FFFFFF" />
          <circle cx="25" cy="18.6" r="0.7" fill="#FFFFFF" fillOpacity="0.85" />
          <path d="M14.6 25.8C15.9 24.2 20.1 24.2 21.4 25.8" stroke="#532B06" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );

    case '🤔':
      return (
        <svg {...svgProps}>
          <YellowSphere />
          <path d="M9.6 12.2C11.2 10.4 13.6 10.2 15.2 11.4" stroke="#6B3A09" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M20.8 12.8C22.4 12.8 24.8 12.6 26.4 11.8" stroke="#6B3A09" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12.8" cy="16.2" r="2.2" fill="#4A2506" />
          <circle cx="23.2" cy="16.2" r="2.2" fill="#4A2506" />
          <path d="M14.4 23.6C16.8 22.8 19.6 22.6 21.8 23.4" stroke="#532B06" strokeWidth="2.1" strokeLinecap="round" />
          {/* Hand on chin */}
          <path d="M8.8 28.4L14.8 26.8C16.2 26.4 17.5 27.6 17 29.1L15.4 33.2H10.2C8.6 33.2 7.8 31.8 8.2 30.2L8.8 28.4Z" fill="#F59E0B" stroke="#B45309" strokeWidth="1.1" />
        </svg>
      );

    case '🔥':
      return (
        <svg {...svgProps}>
          <defs>
            <linearGradient id={gMain} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="45%" stopColor="#FB923C" />
              <stop offset="100%" stopColor="#DC2626" />
            </linearGradient>
            <linearGradient id={gSub} x1="50%" y1="0%" x2="50%" y2="100%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="100%" stopColor="#F59E0B" />
            </linearGradient>
          </defs>
          <path d="M19.8 3.2C20.5 9.2 15.6 11.8 14.8 15.4C14.1 13.8 13.2 12.2 12.6 11C9.2 14.5 7.4 18.6 7.4 22.4C7.4 28.6 12.1 33 18.2 33C24.5 33 29 28.4 29 22.1C29 14.8 24.4 7.8 19.8 3.2Z" fill={`url(#${gMain})`} />
          <path d="M18.6 15.8C18.8 19.2 15.5 21 15.2 23.6C14.5 22.8 14.1 21.8 13.8 20.9C12.4 22.8 12.2 25 12.9 27.1C13.8 29.8 16 31.4 18.4 31.4C21.8 31.4 24.2 28.8 24.2 25.1C24.2 21.2 21.6 18 18.6 15.8Z" fill={`url(#${gSub})`} />
        </svg>
      );

    case '✨':
      return (
        <svg {...svgProps}>
          <defs>
            <linearGradient id={gMain} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FEF08A" />
              <stop offset="55%" stopColor="#FACC15" />
              <stop offset="100%" stopColor="#EA580C" />
            </linearGradient>
          </defs>
          <path d="M19 4L21.8 13.2L31 16L21.8 18.8L19 28L16.2 18.8L7 16L16.2 13.2L19 4Z" fill={`url(#${gMain})`} />
          <path d="M9.5 22L10.9 26.1L15 27.5L10.9 28.9L9.5 33L8.1 28.9L4 27.5L8.1 26.1L9.5 22Z" fill="#FDE047" />
          <path d="M27.5 4.5L28.5 7.5L31.5 8.5L28.5 9.5L27.5 12.5L26.5 9.5L23.5 8.5L26.5 7.5L27.5 4.5Z" fill="#FEF08A" />
        </svg>
      );

    default:
      return (
        <span className={className} style={{ fontSize: size, lineHeight: 1 }}>
          {emoji}
        </span>
      );
  }
}

/**
 * Safely splits plain chat text into React nodes, rendering supported emojis with
 * GlossyEmoji while preserving all escaped text cleanly (never uses innerHTML).
 */
export function renderRichEmojiText(text) {
  if (typeof text !== 'string' || !text) return text;
  const parts = text.split(EMOJI_REGEX);
  if (parts.length === 1) return text;

  return parts.map((part, idx) => {
    if (!part) return null;
    if (EMOJI_LABELS[normalizeEmojiKey(part)]) {
      return (
        <GlossyEmoji
          key={idx}
          emoji={part}
          size="1.25em"
          className="mx-[0.06em] align-[-0.22em]"
        />
      );
    }
    return <Fragment key={idx}>{part}</Fragment>;
  });
}
