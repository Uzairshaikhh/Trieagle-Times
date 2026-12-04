/**
 * Resume type detection from content (never from the file name or claimed MIME type).
 * Accepted: PDF and Word .docx. Legacy .doc (OLE) files are refused: they can carry
 * macros and are hard to scan; applicants are asked to save as PDF or .docx instead.
 */
export interface ResumeType {
  mime: string;
  ext: 'pdf' | 'docx';
  kind: 'PDF' | 'DOCUMENT';
}

export function sniffResume(buf: Buffer): ResumeType | { error: string } {
  if (buf.length < 8) return { error: 'The file is empty or damaged.' };
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf', kind: 'PDF' };
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0)
    return { error: 'Old Word (.doc) files are not accepted. Please save your resume as PDF or .docx.' };
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    // ZIP container: a .docx must contain word/document.xml (entry names are stored in clear).
    const names = buf.toString('latin1');
    if (names.includes('word/document.xml') && names.includes('[Content_Types].xml')) {
      if (names.includes('vbaProject.bin')) return { error: 'Documents containing macros are not accepted.' };
      return { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', kind: 'DOCUMENT' };
    }
    return { error: 'Only PDF or Word (.docx) resumes are accepted.' };
  }
  return { error: 'Only PDF or Word (.docx) resumes are accepted.' };
}
