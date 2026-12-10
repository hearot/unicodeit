import io
import sys

from .replace import replace


def main() -> None:
    """Print the command line arguments with LaTeX replaced by Unicode.

    If the first of them is `--no-shortcuts`, the shortcuts are not converted.
    """
    if isinstance(sys.stdout, io.TextIOWrapper):
        sys.stdout.reconfigure(encoding='utf-8')  # not the default when piped on Windows
    args = sys.argv[1:]
    shortcuts = args[:1] != ['--no-shortcuts']
    if not shortcuts:
        del args[0]
    print(' '.join(replace(f, shortcuts=shortcuts) for f in args))


if __name__ == '__main__':
    main()
