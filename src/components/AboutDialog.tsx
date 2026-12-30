import { X } from "lucide-react";
import { Modal } from "./Modal.tsx";

const link = "font-medium text-blue-700 underline";

export function AboutDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal
      label="License and source code"
      onClose={onClose}
      className="w-[min(30rem,calc(100vw-2rem))] rounded-xl bg-white shadow-2xl"
    >
      <div className="space-y-4 p-6 text-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">License and source code</h2>
          <button type="button" className="btn-tool -mr-2" aria-label="Close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <p>
          MyPDF is free software. You can use, share and change it under the GNU Affero General
          Public License, version 3. It comes with no warranty.
        </p>
        <p>
          It includes Ghostscript, PyMuPDF and pdf2docx by Artifex Software, LibreOffice, and other
          open source software.
        </p>
        <ul className="space-y-2">
          <li>
            <a className={link} href="/mypdf-source.tar.gz" download>
              Download the source code
            </a>
          </li>
          <li>
            <a className={link} href="/LICENSE.txt" target="_blank" rel="noreferrer">
              Read the license
            </a>
          </li>
          <li>
            <a className={link} href="/THIRD_PARTY_NOTICES.txt" target="_blank" rel="noreferrer">
              Third-party notices
            </a>
          </li>
        </ul>
      </div>
    </Modal>
  );
}
