import {
  DEFAULT_LIMITS,
  chatMoney,
  fileSize,
  kindOf,
  precheck,
  toLimits,
} from './negotiation-utils';

const file = (name: string, type: string, size: number): File => {
  const f = new File([new Uint8Array(1)], name, { type });
  Object.defineProperty(f, 'size', { value: size });
  return f;
};
const MB = 1024 * 1024;

describe('chatMoney (§9)', () => {
  it('shows thousands separators and no decimals unless non-zero', () => {
    expect(chatMoney(1250)).toBe('SLE 1,250');
    expect(chatMoney(55.5)).toBe('SLE 55.50');
    expect(chatMoney(null)).toBe('—');
  });
});

describe('fileSize', () => {
  it('uses KB under a megabyte and MB above', () => {
    expect(fileSize(183422)).toBe('179 KB');
    expect(fileSize(6.2 * MB)).toBe('6.2 MB');
  });
});

describe('attachment checks (§7)', () => {
  it('reads server limits, falling back to the documented defaults', () => {
    expect(toLimits(null)).toEqual(DEFAULT_LIMITS);
    expect(toLimits({ maxVideoBytes: 4 * MB }).video.max).toBe(4 * MB);
  });

  it('classifies photos, videos and PDFs and refuses the rest', () => {
    const l = DEFAULT_LIMITS;
    expect(kindOf(file('a.heic', 'image/heic', 10), l)).toBe('Image');
    expect(kindOf(file('a.mp4', 'video/mp4', 10), l)).toBe('Video');
    expect(kindOf(file('a.pdf', 'application/pdf', 10), l)).toBe('File');
    expect(kindOf(file('a.mov', 'video/quicktime', 10), l)).toBeNull();
    expect(kindOf(file('a.zip', 'application/zip', 10), l)).toBeNull();
  });

  it('refuses oversized videos and PDFs, and iPhone MOV, before uploading', () => {
    const l = DEFAULT_LIMITS;
    expect(precheck(file('a.mp4', 'video/mp4', 9 * MB), 'Video', l)).toContain('shorter clip');
    expect(precheck(file('a.mp4', 'video/mp4', 7 * MB), 'Video', l)).toBeNull();
    expect(precheck(file('a.pdf', 'application/pdf', 3 * MB), 'File', l)).toContain('PDFs');
    expect(precheck(file('a.mov', 'video/quicktime', 1), null, l)).toContain('MOV');
  });
});
