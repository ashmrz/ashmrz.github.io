# Default latexmk settings when compiling directly with `latexmk` inside cv/
$pdf_mode = 5; # XeLaTeX
$out_dir = 'build';
$jobname = 'Ashkan_Mirzaei_CV';
$default_files = ('cv.tex');
$silent = 0;
$max_repeat = 5;
set_tex_cmds('-interaction=nonstopmode -halt-on-error %O %S');
