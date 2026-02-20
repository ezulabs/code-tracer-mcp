import type { LanguageAdapter } from './interface.js';

export class AdapterRegistry {
  private adaptersById = new Map<string, LanguageAdapter>();
  private adaptersByExt = new Map<string, LanguageAdapter>();

  register(adapter: LanguageAdapter): void {
    this.adaptersById.set(adapter.id, adapter);
    for (const ext of adapter.extensions) {
      this.adaptersByExt.set(ext, adapter);
    }
  }

  get(id: string): LanguageAdapter | null {
    return this.adaptersById.get(id) ?? null;
  }

  getForFile(filePath: string): LanguageAdapter | null {
    const ext = this.extractExtension(filePath);
    if (!ext) return null;
    return this.adaptersByExt.get(ext) ?? null;
  }

  list(): LanguageAdapter[] {
    return Array.from(this.adaptersById.values());
  }

  supportedExtensions(): string[] {
    return Array.from(this.adaptersByExt.keys());
  }

  private extractExtension(filePath: string): string | null {
    // Use posix extname since file paths in the project are typically forward-slash separated
    const lastDot = filePath.lastIndexOf('.');
    if (lastDot === -1) return null;
    return filePath.slice(lastDot);
  }
}
