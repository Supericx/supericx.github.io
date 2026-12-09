---
layout: default
title: Projects
---
<article>
    <h1 class="page-title">Projects</h1>

    {%- for project in site.data.projects.featured %}
    <section class="project-card">
        <h2>{{ project.name }}</h2>
        {%- if project.description %}
        <p>{{ project.description }}</p>
        {%- endif %}
        {%- if project.tech %}
        <p><strong>Tech Stack:</strong> {{ project.tech }}</p>
        {%- endif %}
        {%- if project.status %}
        <p><strong>Status:</strong> {{ project.status }}</p>
        {%- endif %}
        {%- if project.features %}
        <ul>
            {%- for feature in project.features %}
            <li>{{ feature }}</li>
            {%- endfor %}
        </ul>
        {%- endif %}
        {%- if project.links %}
        <p>{% for link in project.links %}<a href="{{ link.url }}">{{ link.title }}</a>{% unless forloop.last %} · {% endunless %}{% endfor %}</p>
        {%- endif %}
    </section>
    {%- endfor %}
</article>
