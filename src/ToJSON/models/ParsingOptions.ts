export default class ParsingOptions {
  private text?: string;
  private filePath?: string;
  private config?: string;
  private progressFunction?: (linesCount: number, actualLine: number) => void;

  SetText(text: string) {
    this.text = text;
  }

  SetFilePath(path: string) {
    this.filePath = path;
  }

  SetConfigFile(path: string) {
    this.config = require('fs').readFileSync(path, 'utf8');
  }

  SetConfig(config: string) {
    this.config = config;
  }

  GetText() {
    return this.text;
  }

  GetFilePath() {
    return this.filePath;
  }

  GetConfig() {
    // resolved relative to the package, so it also works if the working directory is not the package root
    return this.config ?? require('fs').readFileSync(require('path').join(__dirname, '../../../options/version551.yaml'), 'utf8');
  }

  SetProgressFunction(func: (linesCount: number, actualLine: number) => void) {
    this.progressFunction = func;
  }

  GetProgressFunction(): ((linesCount: number, actualLine: number) => void) | undefined {
    return this.progressFunction;
  }
}
