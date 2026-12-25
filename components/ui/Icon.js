const PATHS = {
  list:    'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  fields:  'M4 5h16v14H4zM4 10h16M10 10v9',
  chart:   'M4 20V4M4 20h16M9 16v-5M14 16V8M19 16v-3',
  key:     'M14.5 9.5a4.5 4.5 0 1 1-2-3.7 4.5 4.5 0 0 1 2 3.7ZM13 13l7 7M17 17l2-2',
  code:    'M9 7l-5 5 5 5M15 7l5 5-5 5',
  folder:  'M3 6h6l2 2h10v11H3z',
  clip:    'M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L14 7.6',
  save:    'M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3ZM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3',
  flow:    'M9 4h6v5H9zM3 15h6v5H3zM15 15h6v5h-6zM12 9v3M6 15v-3h12v3',
  power:   'M12 3v8M6.300 7a8 8 0 1 0 11.400 0',
  heart:   'M3 12h4l3-7 4 14 3-7h4',
  clock:   'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 7v5l3.500 2',
  box:     'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  compare: 'M8 4L4 8l4 4M4 8h13M16 12l4 4-4 4M20 16H7',
  home:    'M4 11l8-7 8 7M6 10v10h12V10',
  menu:    'M4 6h16M4 12h16M4 18h16',
  close:   'M6 6l12 12M18 6L6 18',
  search:  'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l5 5',
  down:    'M12 4v11M7 11l5 5 5-5M5 20h14',
  exit:    'M14 4H5v16h9M10 12h10M17 8l4 4-4 4',
  sun:     'M12 16.500a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9ZM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.400 1.400M17.600 17.600L19 19M19 5l-1.400 1.400M6.400 17.600L5 19',
  moon:    'M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500Z',
  check:   'M5 12.500l4.500 4.500L19 7.500',
  warn:    'M12 4l9 16H3zM12 10v4M12 17h.01',
  info:    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5M12 8h.01',
}

export default function Icon({ name, size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d={PATHS[name] || PATHS.info} />
    </svg>
  )
}
