%-------------------------------------------------------------------------------
% cv.cls -- Clean, dense academic and research CV class
%
% Compatible with Tectonic, XeLaTeX, LuaLaTeX, and pdfLaTeX.
%-------------------------------------------------------------------------------
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{cv}[2026/12/08 v1.0 Clean dense academic CV class]

\DeclareOption*{\PassOptionsToClass{\CurrentOption}{article}}
\ProcessOptions\relax
\LoadClass[10pt,letterpaper]{article}

%-------------------------------------------------------------------------------
% Core Packages
%-------------------------------------------------------------------------------
\RequirePackage[
    letterpaper,
    left=1.35cm,
    right=1.35cm,
    top=1.05cm,
    bottom=1.15cm,
    footskip=0.55cm
]{geometry}

\RequirePackage{iftex}
\RequirePackage{xcolor}
\RequirePackage{enumitem}
\RequirePackage{fancyhdr}
\RequirePackage{lastpage}
\RequirePackage{needspace}
\RequirePackage{fontawesome5}

\ifTUTeX
    \RequirePackage[quiet]{fontspec}
    \setmainfont{TeXGyreTermesX}[
        Extension      = .otf,
        UprightFont    = *-Regular,
        BoldFont       = *-Bold,
        ItalicFont     = *-Italic,
        BoldItalicFont = *-BoldItalic,
        Numbers        = {Tabular,Lining}
    ]
    \RequirePackage[protrusion=true,expansion=false]{microtype}
\else
    \RequirePackage[T1]{fontenc}
    \RequirePackage[utf8]{inputenc}
    \RequirePackage{newtxtext}
    \RequirePackage{textcomp}
    \RequirePackage{microtype}
\fi

\RequirePackage[hidelinks,unicode,pdfusetitle]{hyperref}
\RequirePackage{bookmark}

%-------------------------------------------------------------------------------
% Palette
%-------------------------------------------------------------------------------
\definecolor{cvink}{HTML}{18181B}
\definecolor{cvaccent}{HTML}{1E4E8C}
\definecolor{cvmuted}{HTML}{4B5563}
\definecolor{cvrule}{HTML}{B8C4D4}

%-------------------------------------------------------------------------------
% Global Typography & Page Style
%-------------------------------------------------------------------------------
\setlength{\parindent}{0pt}
\setlength{\parskip}{0pt}
\linespread{1.07}
\color{cvink}
\raggedbottom
\sloppy

\pagestyle{fancy}
\fancyhf{}
\renewcommand{\headrulewidth}{0pt}
\renewcommand{\footrulewidth}{0pt}
\fancyfoot[L]{%
    \ifnum\value{page}>1
        {\fontsize{8pt}{9pt}\selectfont\color{cvmuted}\@cvname}%
    \fi
}
\fancyfoot[R]{%
    {\fontsize{8pt}{9pt}\selectfont\color{cvmuted}Page~\thepage~of~\pageref*{LastPage}}%
}

%-------------------------------------------------------------------------------
% Inline Typographic Helpers (consistent optical sizing across all TeX engines)
%-------------------------------------------------------------------------------
\newcommand*{\cvsup}[1]{\raisebox{0.34ex}{\fontsize{6.6pt}{6.6pt}\selectfont #1}}
\newcommand*{\cvstar}{\cvsup{*}}
\newcommand*{\cvdag}{\cvsup{\textdagger}}
\newcommand*{\me}{\textbf{Ashkan Mirzaei}}

%-------------------------------------------------------------------------------
% Personal Metadata Commands
%-------------------------------------------------------------------------------
\newcommand*{\@cvname}{}
\newcommand*{\@cvphone}{}
\newcommand*{\@cvphonehref}{}
\newcommand*{\@cvemail}{}
\newcommand*{\@cvhomepage}{}
\newcommand*{\@cvlinkedin}{}
\newcommand*{\@cvtwitter}{}
\newcommand*{\@cvscholar}{}

\newcommand*{\cvname}[1]{\renewcommand*{\@cvname}{#1}}
\newcommand*{\cvphone}[2]{\renewcommand*{\@cvphone}{#1}\renewcommand*{\@cvphonehref}{#2}}
\newcommand*{\cvemail}[1]{\renewcommand*{\@cvemail}{#1}}
\newcommand*{\cvhomepage}[1]{\renewcommand*{\@cvhomepage}{#1}}
\newcommand*{\cvlinkedin}[1]{\renewcommand*{\@cvlinkedin}{#1}}
\newcommand*{\cvtwitter}[1]{\renewcommand*{\@cvtwitter}{#1}}
\newcommand*{\cvscholar}[1]{\renewcommand*{\@cvscholar}{#1}}

\newcommand*{\cvsep}{\hspace{0.55em}{\color{cvrule}\textbar}\hspace{0.55em}}
\newcommand*{\cvicon}[1]{{\fontsize{7.8pt}{8pt}\selectfont\color{cvmuted}#1}\hspace{0.28em}}

\newcommand*{\makecvheader}{%
    \hypersetup{%
        pdftitle={\@cvname\ -- Curriculum Vitae},
        pdfauthor={\@cvname},
        pdfsubject={Curriculum Vitae}
    }%
    \begin{center}
        {\fontsize{17.5pt}{20pt}\selectfont\bfseries\color{cvink}\@cvname\par}
        \vspace{2.5pt}
        {\fontsize{8.5pt}{10.5pt}\selectfont\color{cvink}%
            \href{tel:\@cvphonehref}{\@cvphone}%
            \cvsep%
            \href{mailto:\@cvemail}{\@cvemail}%
            \cvsep%
            \href{https://\@cvhomepage}{\@cvhomepage}%
            \cvsep%
            \href{https://www.linkedin.com/in/\@cvlinkedin}{\cvicon{\faLinkedin}LinkedIn}%
            \cvsep%
            \href{https://x.com/\@cvtwitter}{\cvicon{\faTwitter}@\@cvtwitter}%
            \cvsep%
            \href{https://scholar.google.com/citations?user=\@cvscholar}{\cvicon{\faGraduationCap}Google Scholar}%
        \par}
    \end{center}
    \vspace{4pt}
}

%-------------------------------------------------------------------------------
% Section Heading
%-------------------------------------------------------------------------------
\newcommand*{\cvsection}[1]{%
    \par\addvspace{7pt}%
    \needspace{4\baselineskip}%
    {\noindent\fontsize{10.2pt}{12pt}\selectfont\bfseries\color{cvaccent}#1}%
    \hspace{0.5em}%
    {\color{cvrule}\leaders\hrule height 0.5pt\hfill\kern0pt}%
    \par\nopagebreak\vspace{3.5pt}%
}

%-------------------------------------------------------------------------------
% Summary Paragraph
%-------------------------------------------------------------------------------
\newenvironment{cvsummary}{%
    \par\fontsize{9.2pt}{11.4pt}\selectfont\color{cvink}%
}{%
    \par\vspace{2pt}%
}

%-------------------------------------------------------------------------------
% Education Entry (no dates; aligned GPA column flush with right margin)
% Usage: \cveducation{Institution}{Degree}{Location}{Optional GPA value}
%-------------------------------------------------------------------------------
\newlength{\cvgpacolwidth}
\AtBeginDocument{%
    \settowidth{\cvgpacolwidth}{{\fontsize{8.8pt}{11.3pt}\selectfont GPA: \textbf{19.92/20}}}%
}
\newcommand*{\cveducation}[4]{%
    \par\noindent
    {\fontsize{9.2pt}{11.3pt}\selectfont%
        \textbf{#1}, \textit{#2}%
        \if\relax\detokenize{#3}\relax\else\ {\color{cvrule}\textbar}\ {\color{cvmuted}#3}\fi
        \hfill
        \if\relax\detokenize{#4}\relax\else%
            \makebox[\cvgpacolwidth][l]{{\fontsize{8.8pt}{11.3pt}\selectfont #4}}%
        \fi
    }%
    \par\vspace{2pt}%
}

%-------------------------------------------------------------------------------
% Experience Entry
% Usage: \cvexperience{Organization}{Role}{Location}{Dates}{Description}
%-------------------------------------------------------------------------------
\newcommand*{\cvexperience}[5]{%
    \par\needspace{3.5\baselineskip}%
    \noindent
    {\fontsize{9.4pt}{11.5pt}\selectfont%
        \textbf{#1}, \textit{#2}%
        \if\relax\detokenize{#3}\relax\else\ {\color{cvrule}\textbar}\ {\color{cvmuted}#3}\fi
        \hfill{\fontsize{8.7pt}{11.5pt}\selectfont\color{cvmuted}#4}%
    }%
    \par\nopagebreak\vspace{1.5pt}%
    {\fontsize{9.1pt}{11.2pt}\selectfont #5\par}%
    \vspace{4.5pt}%
}

%-------------------------------------------------------------------------------
% Dense Bullet Lists
%-------------------------------------------------------------------------------
\newenvironment{cvlist}[1][2.2pt]{%
    \begin{itemize}[
        leftmargin=1.15em,
        label={\fontsize{6.5pt}{6.5pt}\selectfont\color{cvaccent}\textbullet},
        labelsep=0.5em,
        itemsep=#1,
        parsep=0pt,
        topsep=0pt,
        partopsep=0pt
    ]
    \fontsize{9.1pt}{11.1pt}\selectfont
}{%
    \end{itemize}%
    \vspace{1pt}%
}

\newenvironment{cvpublist}{%
    \begin{itemize}[
        leftmargin=1.15em,
        label={\fontsize{6.5pt}{6.5pt}\selectfont\color{cvaccent}\textbullet},
        labelsep=0.5em,
        itemsep=1.55pt,
        parsep=0pt,
        topsep=0pt,
        partopsep=0pt
    ]
    \fontsize{9.0pt}{10.75pt}\selectfont
}{%
    \end{itemize}%
    \vspace{1pt}%
}

%-------------------------------------------------------------------------------
% Honor / Award Row (with consistent right-aligned date)
% Usage: \cvhonor{Description}{Date}
%-------------------------------------------------------------------------------
\newcommand*{\cvhonor}[2]{%
    \item #1\hfill{\fontsize{8.7pt}{11pt}\selectfont\color{cvmuted}#2}%
}

%-------------------------------------------------------------------------------
% Publication Entry
% Usage: \cvpub[url]{Authors}{Title}{Venue}[Optional Highlight]
%-------------------------------------------------------------------------------
\NewDocumentCommand{\cvpub}{o m m m o}{%
    \item #2,
    \IfValueTF{#1}{\href{#1}{\textbf{#3}}}{\textbf{#3}},
    \textit{#4}\IfValueT{#5}{\ \textbf{\color{cvaccent}(#5)}}.%
}

\newcommand*{\cvnote}[1]{%
    {\noindent\fontsize{8.3pt}{10pt}\selectfont\color{cvmuted}#1\par}%
    \vspace{2pt}%
}

%-------------------------------------------------------------------------------
% Talk Entry (with consistent right-aligned date)
% Usage: \cvtalk[url]{Title}{Venue}{Date}[Optional Link Label]
%-------------------------------------------------------------------------------
\NewDocumentCommand{\cvtalk}{o m m m o}{%
    \item \IfValueTF{#1}{\href{#1}{\textbf{#2}}}{\textbf{#2}}, #3%
    \IfValueT{#1}{\IfValueT{#5}{\ {\fontsize{8.3pt}{10pt}\selectfont\color{cvaccent}\href{#1}{[#5]}}}}%
    \hfill{\fontsize{8.7pt}{11pt}\selectfont\color{cvmuted}#4}%
}

%-------------------------------------------------------------------------------
% Service Entry
% Usage: \cvservice{Category}{Details}
%-------------------------------------------------------------------------------
\newcommand*{\cvservice}[2]{%
    \item \textbf{#1:} #2%
}
