<?php

namespace App\Domain\Content;

/** Fictional site only, independently seeded from the legacy technical fixture. */
final class DemoFixture
{
    public const ORIGIN='https://kern.example.test';
    public const SITE_TITLE='Kern Demo Company';
    public const NAVIGATION=[
        ['label'=>'Home','path'=>'/'],['label'=>'About','path'=>'/about'],
        ['label'=>'Services','path'=>'/services'],['label'=>'Staff','path'=>'/staff'],
        ['label'=>'News','path'=>'/news'],['label'=>'Contact','path'=>'/contact'],
    ];

    public static function items(): array
    {
        $rows=[
            ['page','/','Kern Demo Company','A fictional company providing field services. Explore our team and services.',[]],
            ['page','/about','About','We build practical solutions and care about good service.',[]],
            ['page','/services','Services','Explore our field testing, equipment and training services.',[]],
            ['service','/services/field-testing','Field Testing','Test equipment and processes in representative conditions.',['summary'=>'Practical testing and inspection.']],
            ['service','/services/equipment','Equipment','Our fictional team provides suitable equipment for each project.',['summary'=>'Equipment guidance and support.']],
            ['service','/services/training','Training','Help your team learn safe and effective procedures.',['summary'=>'Hands-on learning for teams.']],
            ['page','/staff','Staff','Meet the fictional team.',[]],
            ['staff','/staff/sample-person','Sample Person','Sample Person coordinates the fictional field service team.',['role'=>'Field services coordinator']],
            ['page','/news','News','Read updates from the fictional company.',[]],
            ['article','/news/first-announcement','First Announcement','The fictional demo company is pleased to share its new site.',['summary'=>'A new demo website.','published_on'=>'2026-12-29']],
            ['page','/contact','Contact','Contact form functionality will be implemented in a later milestone.',[]],
            ['page','/404','Page not found','We could not find that page. Please use the navigation.',[]],
            ['article','/news/guard-private','Private Draft','Unpublished fictional draft, must not leak.',['summary'=>'Private synthetic fixture.','published_on'=>'2026-12-29']],
        ];
        $links=[
            '/'=>[['/services','Explore services'],['/contact','Contact us']],
            '/services'=>[['/services/field-testing','Field testing'],['/services/equipment','Equipment'],['/services/training','Training']],
            '/staff'=>[['/staff/sample-person','Meet Sample Person']],
            '/news'=>[['/news/first-announcement','Read the first announcement']],
        ];
        $items=[];
        foreach($rows as $i=>[$type,$path,$title,$paragraph,$fields]) {
            $n=sprintf('%012d',$i+1);
            $body='<!-- wp:heading {"level":1} -->'."\n".'<h1 class="wp-block-heading">'.htmlspecialchars($title,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8')."</h1>\n<!-- /wp:heading -->\n\n".
                "<!-- wp:paragraph -->\n<p>".htmlspecialchars($paragraph,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8')."</p>\n<!-- /wp:paragraph -->";
            if (isset($links[$path])) {
                $buttons=[];
                foreach ($links[$path] as [$href,$label]) {
                    $buttons[]='<!-- wp:button -->'."\n".'<div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="'.$href.'">'.htmlspecialchars($label,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8')."</a></div>\n<!-- /wp:button -->";
                }
                $body.="\n\n<!-- wp:buttons -->\n".'<div class="wp-block-buttons">'.implode("\n\n",$buttons)."</div>\n<!-- /wp:buttons -->";
            }
            if ($path==='/') $body.="\n\n".'<!-- wp:image {"sizeSlug":"full","linkDestination":"none"} -->'."\n".'<figure class="wp-block-image size-full"><img src="/fixtures/kern-sample.png" alt="A simple yellow kernel illustration"/></figure>'."\n<!-- /wp:image -->";
            $items[]=['id'=>'31111111-1111-4111-8111-'.$n,'revision_id'=>'32222222-2222-4222-8222-'.$n,
                'type'=>$type,'path'=>$path,'title'=>$title,'fields'=>$fields,
                'seo'=>$path==='/404'?['noindex'=>true]:[],
                'body'=>$body,
            ];
        }
        return $items;
    }
}
